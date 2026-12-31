// End-to-end smoke (D68, ArtCraft P6 §3): each scenario drives the real UI with the mouse in headless Edge against the e2e build, a real
// orchestrator and the fake engine, and checks the outcome on the page and through the API. Scenarios are independent: each opens a
// fresh page and picks its own assets; they share one project (global-setup.ts), so none relies on another's leftovers.
import { retired } from '../src/studio/words'
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Locator } from '@playwright/test'
import { api, appUrl, binTiles, centre, contextChoose, contextSub, env, expect, openHome, openShell, test, thumbsLoaded } from './fixtures'

interface AssetLite { id: string; job_id: string | null }
interface Group { id: string; name: string; items: { kind: string; id: string }[] }

test('open the project: the Bin shows tiles and their thumbnails load; the Project menu, the layer tabs, Models & engine in ☰ (B2a, D159)', async ({ page }) => {
  expect((await api<{ variant: string }>('GET', '/health')).variant).toBe(env().variant)          // LOOM2_VARIANT reached the orchestrator
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches')
  await expect(binTiles(page).first()).toBeVisible()
  expect(await thumbsLoaded(page, 12)).toBeGreaterThanOrEqual(Math.min(12, env().assets))
  // the Project menu leads the tabs: the open project's name, New / Open / Close and the recents
  const projectTab = page.locator('nav.tabs button.project-tab')
  await expect(page.locator('nav.tabs > button').first()).toHaveClass(/project-tab/)
  await expect(projectTab.locator('.project-name')).not.toHaveText('none open')
  await projectTab.click()
  await expect(page.locator('.menu.project-menu button', { hasText: 'New project' })).toBeVisible()
  await expect(page.locator('.menu.project-menu button', { hasText: /^Close / })).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/project-menu.png', clip: { x: 0, y: 0, width: 1100, height: 260 } })
  await projectTab.click()
  await expect(page.locator('.menu.project-menu')).toHaveCount(0)
  // D157: the layers in the work's order; Models & engine is a sheet in ☰
  await expect(page.locator('nav.tabs button.tab:not(.project-tab)')).toHaveText([/^World/, /^Story/, /^Clay/, /^Post/, /^Frames/, /^Episode/, /^Bin/, /^Edit/])   // D261: the order of the work; D265: Edit after the Bin
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^Bin/)
  await page.locator('button[aria-label="app menu"]').click()
  await page.locator('.menu button', { hasText: 'Models & engine' }).click()
  await expect(page.locator('.modal.models-sheet table.grid tbody tr').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.modal.models-sheet')).toHaveCount(0)
})

test('no keep / reject and no ratings (D122): not in the Bin\'s tile menu, its Inspector or the asset (B2a)', async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches')
  const tile = binTiles(page).nth(3)
  const id = (await tile.getAttribute('data-id'))!
  await tile.click({ button: 'right' })
  const items = page.locator('.ctx-menu button.item')
  await expect(items.filter({ hasText: /^Tag…/ })).toHaveCount(1)
  for (const gone of [/^Keep/, /^Reject/, /^Clear keep/, /^Rate/]) await expect(items.filter({ hasText: gone })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${id}"]`).click()
  const insp = page.locator('[data-testid="bin-inspector"]')
  await expect(insp).toContainText('home')
  await expect(insp.locator('.judge, .stars-edit')).toHaveCount(0)
  for (const gone of ['Keep', 'Reject', 'Rate']) await expect(insp.getByRole('button', { name: gone, exact: true })).toHaveCount(0)
  await page.keyboard.press('k')                                                         // K and X are no keys in the Bin
  await page.keyboard.press('x')
  const a = await api<Record<string, unknown>>('GET', `/assets/${id}`)
  expect('state' in a || 'rating' in a).toBe(false)
  await expect(api('GET', '/assets?sort=rating_desc')).rejects.toThrow(/422/)
})

test('drag a tile onto a home in the Bin\'s tree with the mouse: it moves into that home; a heading takes none (B2a, D159)', async ({ page }) => {
  await api('POST', '/bin/homes', { path: 'world/look' })
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches')                                                                   // B4: the free pictures' home
  const tile = binTiles(page).nth(1)
  const id = (await tile.getAttribute('data-id'))!
  const row = page.locator('[data-testid="bin-tree"] .b-node[data-path="world/look"]')
  const heading = page.locator('[data-testid="bin-tree"] .b-node[data-path="world"]')
  // a real pointer drag (frame/drag.ts: pointer events, never HTML5 drag and drop): press, pass the 5 px threshold, carry, release
  const from = await centre(tile), to = await centre(row), over = await centre(heading)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y + 8, { steps: 3 })
  await expect(page.locator('.drag-ghost')).toBeVisible()
  await page.mouse.move(over.x, over.y, { steps: 8 })
  await expect(page.locator('.drag-ghost')).toContainText('a heading holds no things')
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await expect(row).toHaveClass(/drop-over/)
  await page.mouse.up()
  await expect(page.locator('.drag-ghost')).toHaveCount(0)
  await expect.poll(async () => (await api<{ path: string }>('GET', `/bin/things/${id}`)).path, { timeout: 10_000 }).toBe('world/look')
  await expect(page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${id}"]`)).toHaveCount(0)        // it left the Sketches
})

test('Make with Klein 4B in Sketches: the fake engine answers, the job runs the model picked in the column and the picture lands in Sketches (B2a)', async ({ page }) => {
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await expect(col).toBeVisible()
  await col.locator('#gen-sec-model').scrollIntoViewIfNeeded()
  await col.locator('.model-card').filter({ has: page.locator('span', { hasText: /^Klein 4B$/ }) }).click()
  await expect(col.locator('.model-card.active span').first()).toHaveText('Klein 4B')
  await col.locator('#gen-sec-prompt').scrollIntoViewIfNeeded()
  await col.locator('#gen-sec-prompt .segmented button', { hasText: /^Text$/ }).click()
  await col.locator('.text-prompt textarea').fill('a lighthouse on a cliff at dusk, storm clouds, wide shot')
  const go = col.locator('button', { hasText: /^Make \d+ sketch/ })
  await expect(go).toBeEnabled()
  const count = Number((await go.textContent())!.match(/Make (\d+)/)![1])
  const before = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  await go.click()
  // the job ran the model chosen in the UI (its id comes from /capabilities, D65 — no model id in the test)
  const caps = await api<{ models: Record<string, { label: string }> }>('GET', '/capabilities')
  const klein4b = Object.entries(caps.models).find(([, m]) => m.label === 'Klein 4B')![0]
  type JobLite = { id: string; status: string; recipe: { model_id?: string }; origin: { surface?: string } | null; result: { asset_ids?: string[] } | null }
  const jobOf = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => !before.has(j.id) && j.origin?.surface === 'sketch')
  await expect.poll(async () => (await jobOf())?.status, { timeout: 45_000 }).toBe('done')
  const job = (await jobOf())!
  expect(job.recipe.model_id).toBe(klein4b)
  expect(count).toBeGreaterThanOrEqual(1)
  expect(job.result?.asset_ids?.length).toBeGreaterThanOrEqual(1)                                       // a sketch is a job each
  const newest = job.result!.asset_ids![0]
  await expect.poll(async () => (await api<{ path: string }>('GET', `/bin/things/${newest}`)).path, { timeout: 10_000 }).toBe('world/sketches')
  const tile = page.locator(`.w-tile[data-id="${newest}"]`)
  await expect(tile).toBeVisible()
  await expect.poll(() => tile.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
})

test('Edit opens from a Bin tile on WebGL2 (B2a): a mouse stroke dirties the document, its foot says so, and Save beside it puts the new version in the picture\'s home', async ({ page }) => {
  await openShell(page, 'bin', { renderer: 'webgl' })
  await openHome(page, 'world/sketches')
  const tile = binTiles(page).nth(5)
  const src = (await tile.getAttribute('data-id'))!
  await contextChoose(page, tile, 'Open in Edit')
  await expect(page.locator('[data-testid="world-edit"]')).toBeVisible()                                  // World's Edit, a free edit over the Sketches
  await expect(page.locator('.badge-renderer')).toHaveText(/WebGL2/)
  const canvas = page.locator('.edit-canvas canvas')
  await expect(canvas).toBeVisible()
  await page.waitForFunction(() => !!(window as unknown as { __loom2Editor: { getState: () => { doc: { id: string } | null } } }).__loom2Editor.getState().doc?.id)
  await page.locator('#edit-sec-tools').scrollIntoViewIfNeeded()
  await page.locator('button[title^="Brush"]').first().click()
  const box = (await canvas.boundingBox())!
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(cx - 120, cy - 20)
  await page.mouse.down()
  for (let i = 1; i <= 24; i++) await page.mouse.move(cx - 120 + i * 10, cy - 20 + Math.sin(i / 3) * 30)
  await page.mouse.up()
  const save = page.locator('.w-edit-foot button.primary')
  await expect(save).toHaveText('Save beside it •')
  await save.click()
  await expect(save).toHaveText('Save beside it')
  const home = (await api<{ path: string }>('GET', `/bin/things/${src}`)).path
  await expect.poll(async () => {
    const kids = (await api<{ children: { to_id: string }[] }>('GET', `/lineage/${src}`)).children
    return kids.length ? (await api<{ path: string }>('GET', `/bin/things/${kids[kids.length - 1].to_id}`)).path : null
  }, { timeout: 15_000 }).toBe(home)
  await expect(page.locator('.w-edit-foot').getByRole('button', { name: /Export PNG/ })).toBeVisible()  // Edit's own foot
})

// D263: Performance's start and end slots filled from the drawer went with Process — a picture is given to a shot by For a shot ▸ (D259)

/** B4 (D159): the newest pictures in World › Sketches, where the free ones live (the newest Unprocessed ones before), newest first. */
async function sketchPics(n: number): Promise<AssetLite[]> {
  type N = { id: string; path: string; children: N[] }
  const find = (ns: N[]): N | undefined => { for (const x of ns) { if (x.path === 'world/sketches') return x; const k = find(x.children); if (k) return k } return undefined }
  const s = find((await api<{ homes: N[] }>('GET', '/bin/tree')).homes)!
  return (await api<{ items: { asset: AssetLite & { kind: string } }[] }>('GET', `/bin/homes/${s.id}/items?limit=${Math.max(n * 3, 20)}`)).items.map((x) => x.asset).filter((a) => a.kind === 'image').slice(0, n)
}

/** B4: a home of the Dock's drawer opened, its parents unfolded (`world/sketches`). */
async function drawerHome(page: import('@playwright/test').Page, path: string): Promise<void> {
  const homes = page.locator('[data-testid="bin-drawer-homes"]')
  const parts = path.split('/')
  for (let i = 1; i < parts.length; i++) {
    const chev = homes.locator(`.b-node[data-path="${parts.slice(0, i).join('/')}"] > .b-chev[aria-label="Unfold"]`)
    if (await chev.count()) await chev.click()
  }
  await homes.locator(`.b-node[data-path="${path}"] .b-open`).click()
  await drawerListed(page)
}
/** The drawer's list is the one asked for: until it comes the one before it stays, and its tiles are replaced under the mouse. */
const drawerListed = (page: import('@playwright/test').Page) => expect(page.locator('.dock .bin-bar > .meta').first()).not.toHaveText('loading…')

/** D119 (SC2): the Library's presets sit behind each group's + — open the group's panel and click the tile by its name; the panel closes
 *  with the next click elsewhere. `group`: figures | sets | blocks | templates (the Scene section), poses (the Motion section). */
async function libAdd(page: import('@playwright/test').Page, group: string, name: string): Promise<void> {
  const source = ({ figures: 'characters', sets: 'places', props: 'props', blocks: 'blocks', meshes: 'meshes' } as Record<string, string>)[group]
  if (!source) {                                                                                // templates and poses keep their row's ＋ (save and add)
    const row = page.locator(`.lib-row[data-group="${group}"]`)
    if (!(await row.locator('[data-preset-panel-btn][aria-expanded="true"]').count())) await row.locator('[data-preset-panel-btn]').click()
    await page.locator(`[data-preset-panel] button.preset-icon[aria-label^="${name}"]`).click()
    await page.locator('[data-preset-panel] button[aria-label="close the presets"]').click()
    return
  }
  // PW1 (D272): what to add is the Assemble library's — its source, then the tile (a click: the floor in the camera's frame)
  const lib = page.locator('[data-testid="assemble"]')
  await lib.scrollIntoViewIfNeeded()
  await lib.locator(`.lib-sources button[data-source="${source}"]`).click()
  await lib.locator(`.lib-shelf button.preset-icon[aria-label^="${name}"]`).first().click()
}
/** PW1 (D272): one of the Assemble library's buttons (Add light, Add image plane…, Add scatter) under its source. */
async function libAction(page: import('@playwright/test').Page, source: string, label: RegExp | string): Promise<void> {
  const lib = page.locator('[data-testid="assemble"]')
  await lib.scrollIntoViewIfNeeded()
  await lib.locator(`.lib-sources button[data-source="${source}"]`).click()
  await lib.locator('.lib-shelf button', { hasText: label }).click()
}

let figures = 0
/** D183 (C2c): a scene holds characters, as their shells — a figure is added by picking a character from the Figures ＋ (no adult or
 *  child preset there); the test's own character, made through the API, its figure taking its name (M8). */
async function addCharacter(page: import('@playwright/test').Page): Promise<{ id: string; name: string }> {
  const name = `Fig ${Date.now().toString(36)}${(figures++).toString(36)}`
  const img = await freePicture()
  const who = await api<{ id: string; name: string }>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: img, appearance: 'a figure in grey' })
  await libAdd(page, 'figures', name)
  return who
}

/** B2a (D159): a shot on a scene of its own with its Clay open — its stage named `name` (the old shell's *New stage…*). */
async function clayShot(page: import('@playwright/test').Page, name: string): Promise<{ shot: string; stage: string }> {
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: name, scene: 'new' })
  const sid = (await api<{ versions: { stage_id: string }[] }>('GET', `/story/shots/${a.shot_id}`)).versions[0].stage_id
  const st = await api<Record<string, unknown>>('GET', `/stages/${sid}`)
  if (st.name !== name) await api('PUT', `/stages/${sid}`, { ...st, name })
  await openShell(page, `shots/${a.shot_id}/clay`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await freeView(page)
  return { shot: a.shot_id, stage: sid }
}
/** B2a: a shot on a stage made through the API, its Clay open (the shot linked to the stage and its first camera). */
async function clayOn(page: import('@playwright/test').Page, stageId: string, title = 'Shot'): Promise<string> {
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title, scene: 'new' })
  const st = await api<{ cameras: { id: string }[] }>('GET', `/stages/${stageId}`)
  await api('PUT', `/story/shots/${a.shot_id}/versions/v1/source`, { stage_id: stageId, camera_id: st.cameras[0]?.id ?? null })
  await openShell(page, `shots/${a.shot_id}/clay`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await freeView(page)
  return a.shot_id
}
/** D186 (B2a before it: World's Sketches › From a stage): a still of the open shot's stage — Clay's *Still* section (the frame form with its
 *  model card, Render frame ▶ at its end). */
async function fromStageIn(page: import('@playwright/test').Page): Promise<void> {
  await toLevel(page, 'clay')
  await section(page, 'still')
  await expect(page.locator('.shot-tab')).toBeVisible()
}
/** B2a: Clay's free view (Shots opens Clay through the shot's camera; the old shell opened the free view). */
async function freeView(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.locator('.cam-pill .cam-pill-main')).toBeVisible()
  if (await page.locator('.frame-guides').count()) await page.locator('.cam-pill .cam-pill-main').click()
  await expect(page.locator('.frame-guides')).toHaveCount(0)
}
/** B2a: a section of the level's column in view (the old rail scrolled to it). */
async function section(page: import('@playwright/test').Page, id: string): Promise<void> {
  if (id === 'still') { await propsTab(page, 'render'); await page.locator('#render-still').evaluate((el) => el.scrollIntoView({ block: 'start' })); return }   // K9b (D217): the Still is Render's
  await page.locator(`#anim-sec-${id}`).evaluate((el) => el.scrollIntoView({ block: 'start' }))
}
/** K9 (D217): a tab of the workspace's Properties (one shows at a time). */
async function propsTab(page: import('@playwright/test').Page, tab: string): Promise<void> {
  await page.locator(`[data-testid="properties"] .props-tabs button[data-tab="${tab}"]`).click()
  await expect(page.locator('[data-testid="properties"]')).toHaveAttribute('data-tab', tab)
}
/** B2a: the open shot's level, from the rail. C0 (D181): Clay is a layer of its own — the rail's Clay opens the shot's scene there. */
/** RS4 (D197): the open shot on Clay's bench, in a mode — Scene or Draft (D263: Process retired); reached from Shots' rail (its level
 *  buttons open the bench) or, already in Clay, from the header's modes. */
async function toLevel(page: import('@playwright/test').Page, level: 'clay' | 'draft'): Promise<void> {
  const mode = level === 'clay' ? 'scene' : 'draft'
  const clay = page.locator('[data-testid="clay-layer"]')
  if (!(await clay.isVisible())) {                                                                     // RS5: from Shots, the ledger's Open in Clay ▸
    if (!(await page.locator('[data-testid="shots-layer"]').isVisible())) await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
    await page.locator('[data-testid="shots-header"] button', { hasText: 'Open in Clay' }).click()
    await expect(clay).toHaveAttribute('data-rail', 'shot')
  }
  await page.locator(`[data-testid="clay-shot-modes"] button[data-mode="${mode}"]`).click()
  await expect(clay).toHaveAttribute('data-rail', 'shot')
  await expect(clay).toHaveAttribute('data-mode', mode)
  if (mode === 'scene') await expect(page.locator('[data-testid="clay-scene"] canvas').first()).toBeVisible({ timeout: 20_000 })
}
/** D267 (was Process › Layered's *Make the final shot…*): the Layered final started from Draft — the Layered tile's *make them* asks the
 *  same question (the layers, the frames, the plate's choice); the final's rows are then Properties' Final shot tab (`finalRows`). */
async function makeFinalShot(page: import('@playwright/test').Page): Promise<void> {
  await toLevel(page, 'draft')
  await page.locator('[data-testid="draft-none"] [data-starter="layered"] .d-need.no button', { hasText: 'make them' }).click()
}
/** D267 F2: the final's rows — the plate, each figure's performance, the matte, the assembly — in Draft's Properties › Final shot. */
async function finalRows(page: import('@playwright/test').Page): Promise<void> {
  await propsTab(page, 'final')
  await expect(page.locator('.final-section')).toBeVisible({ timeout: 60_000 })
}

/** B2a → C0 → RS1 (D197): an entity version's 3D in World's Clay mode — its builder (the body, the model or the set) in the left column, its bench in the centre. */
async function openLibrary(page: import('@playwright/test').Page, cls: 'character' | 'prop' | 'place', id: string, version = 'v1'): Promise<void> {
  await openShell(page, `world/${cls}/${id}/${version}/clay`)
  await expect(page.locator('[data-testid="world-header"]')).toContainText(version)
  await expect(page.locator('[data-testid="world-clay-builder"]')).toBeVisible()
}
/** RS1: a part of World's Clay (Figure · Skeleton · Poses · Bench; Model; Set). */
async function clayTab(page: import('@playwright/test').Page, label: string): Promise<void> {
  await page.locator('[data-testid="world-clay-tabs"] button', { hasText: label }).click()
  await expect(page.locator('[data-testid="world-clay-tabs"] button.active')).toHaveText(label)
}

/** D161: World's Make — the sheet's words at its top, then the picture settings. */
async function openMake(page: import('@playwright/test').Page, cls: 'character' | 'prop' | 'place', id: string, version = 'v1'): Promise<void> {
  await openShell(page, `world/${cls}/${id}/${version}`)
  await expect(page.locator('[data-testid="world-sheet"] .cast-sheet')).toBeVisible()
}

type EdWin = { __loom2Editor?: { getState: () => { doc?: { id: string }; tool: string } }; __loom2AiPanel?: { getState: () => { op: string; selMode: string } } }
const editorTool = (page: import('@playwright/test').Page) => page.evaluate(() => { const w = window as unknown as EdWin; const ed = w.__loom2Editor?.getState(); const ai = w.__loom2AiPanel?.getState()
  return ed ? { doc: !!ed.doc, tool: ed.tool, op: ai?.op, sel: ai?.selMode } : null })

test('quick starts (D71, B2a; D265): "Select subject…" on a Bin picture reaches the Edit tab with AI Select · Subject in one click; the deep link does too', async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await binTiles(page).nth(8).click()
  await page.locator('[data-testid="bin-inspector"] button', { hasText: 'Start from it' }).click()
  await page.locator('.ctx-menu button.item', { hasText: 'Select subject…' }).click()
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toEqual({ doc: true, tool: 'ai', op: 'select', sel: 'subject' })
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^Edit/)                                  // D265: a sketch is no entity's — the Edit tab
  await expect(page.locator('[data-testid="world-edit"]')).toBeVisible()
  const pic = await freePicture()
  await openShell(page, 'world', { suite: 'edit', tool: 'ai', ai: 'upscale', asset: pic })
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true, tool: 'ai', op: 'upscale' })
  await expect(page.locator('[data-testid="world-edit"]')).toBeVisible()
})

test("Instruct (D151): the AI tab's edit by instruction — the deep link opens it, it refuses without an instruction and runs with one; the canvas menu shows it (in World's Edit, B2a)", async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await binTiles(page).nth(8).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Select subject…/ }).click()                    // World's Edit with a document (D71)
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true, tool: 'ai' })
  await page.getByRole('button', { name: 'Instruct', exact: true }).click()
  await expect.poll(() => editorTool(page), { timeout: 10_000 }).toMatchObject({ op: 'instruct' })
  const run = page.getByRole('button', { name: /^AI ▶ Instruct/ })
  await expect(run).toBeDisabled()
  await expect(page.locator('p.hint', { hasText: 'say what to change' })).toBeVisible()
  await page.locator('textarea[placeholder^="what to change"]').fill('make it dusk, the lamps lit')
  await expect(run).toBeEnabled()
  await expect(run).toHaveText(/×2$/)                                                                     // two candidates by default (≈ 32 s each)
  await page.screenshot({ path: 'node_modules/.e2e/d151-instruct.png' })
  const pic = await freePicture()
  await openShell(page, 'world', { suite: 'edit', tool: 'ai', ai: 'instruct', asset: pic })
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ tool: 'ai', op: 'instruct' })
})

test("the reference deck (D152): Inpaint and Refine show the model's slots in the AI tab, Remove shows none; the deck keeps its shape across operations (in World's Edit, B2a)", async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await binTiles(page).nth(8).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Select subject…/ }).click()                    // World's Edit with a document (D71)
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true, tool: 'ai' })
  await page.getByRole('button', { name: 'Inpaint', exact: true }).click()
  const slots = page.locator('.ref-slots.ai-refs')
  await expect(slots).toBeVisible()
  const max = Number(await slots.getAttribute('data-max'))
  expect(max).toBeGreaterThanOrEqual(1)
  await expect(slots.locator('.ref-slot')).toHaveCount(max)
  await expect(slots.locator('.ref-slot').first()).toHaveAttribute('title', /drop a picture from the Bin here/)
  await page.screenshot({ path: 'node_modules/.e2e/d152-refs.png' })
  await page.locator('.tool-opts select').first().selectOption('remove')                                 // Remove: no references
  await expect(page.locator('.ref-slots.ai-refs')).toHaveCount(0)
  await page.locator('.tool-opts select').first().selectOption('fill')
  await page.getByRole('button', { name: 'Refine', exact: true }).click()
  await expect(page.locator('.ref-slots.ai-refs')).toHaveCount(1)
})

test('text layers (D154): the Text tool places text typed in place; the layer is marked and editable in Properties; Rasterize text drops the block (in World’s Edit, B2a)', async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await binTiles(page).nth(8).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Select subject…/ }).click()                    // World's Edit with a document (D71)
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true, tool: 'ai' })
  await page.locator('#edit-sec-tools').scrollIntoViewIfNeeded()                                       // the toolbox, in the column (no rail)
  await page.getByRole('button', { name: 'T Text', exact: true }).click()                                   // the toolbox button (its key and label)
  await expect.poll(() => editorTool(page)).toMatchObject({ tool: 'text' })
  const box = (await page.locator('.edit-canvas').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)                                 // a click: point text, the inline editor opens
  const ta = page.locator('.text-edit textarea')
  await expect(ta).toBeVisible()
  await ta.fill('Scene 1')
  await page.locator('.text-edit-bar button[title^="Apply text"]').click()
  await expect(page.locator('.text-edit')).toHaveCount(0)
  const row = page.locator('.layer-row', { hasText: 'Scene 1' })
  await expect(row).toBeVisible()
  await expect(row.locator('.kind')).toContainText('T ·')
  await page.locator('.tabs2 button', { hasText: 'properties' }).click()
  await expect(page.locator('.props .text-content')).toHaveValue('Scene 1')
  await page.screenshot({ path: 'node_modules/.e2e/d154-text.png' })
  await page.getByRole('button', { name: 'Rasterize text' }).click()
  await expect(page.locator('.props .text-content')).toHaveCount(0)
  await page.locator('.tabs2 button', { hasText: 'layers' }).click()
  await expect(row.locator('.kind')).not.toContainText('T ·')
})

test('the detachable loupe (D155, B2a): Detach ↗ in the Bin\'s large view opens a second window that follows the Bin until it is held', async ({ page, context }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches')
  await binTiles(page).nth(7).dblclick()
  const loupe = page.locator('[data-testid="bin-loupe"]')
  await expect(loupe).toBeVisible()
  const [popup] = await Promise.all([context.waitForEvent('page'), loupe.locator('.facts').getByRole('button', { name: /^Detach/ }).click()])
  await popup.waitForLoadState()
  const img = popup.locator('.detached-loupe .view img')
  await expect(img).toBeVisible({ timeout: 30_000 })
  const src0 = (await img.getAttribute('src'))!
  expect(src0).toContain('/assets/')
  await loupe.locator('.facts').getByRole('button', { name: 'Next', exact: true }).click()          // the main window moves on: the second follows
  await expect.poll(() => img.getAttribute('src')).not.toBe(src0)
  await popup.getByRole('button', { name: /^Following/ }).click()                                  // held: it stays
  const held = await img.getAttribute('src')
  await loupe.locator('.facts').getByRole('button', { name: 'Next', exact: true }).click()
  await page.waitForTimeout(600)
  expect(await img.getAttribute('src')).toBe(held)
  await expect(popup.locator('.detached-loupe')).toHaveAttribute('data-following', 'held')
  await popup.screenshot({ path: 'node_modules/.e2e/d155-detached.png' })
  await popup.close()
})

test("the camera move (D156): the camera model shows a camera control under the preset; the plain model shows none (World › Sketches' motion test, D263)", async ({ page }) => {
  const pic = await freePicture(`cam${Date.now().toString(36)}`)                                          // D263: the image-to-video form is the motion test's (Process retired)
  const home = await api<{ id: string }>('POST', '/bin/homes', { path: 'world/sketches' })
  await api('POST', '/groups/move', { items: [{ kind: 'asset', id: pic }], to: home.id })
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await page.locator(`.w-tile[data-id="${pic}"]`).click()
  await col.locator('.w-sketch-what button', { hasText: 'Motion test' }).click()
  await expect(col.locator('[data-testid="sketch-motion"]')).toBeVisible()
  const cam = page.locator('.model-card').filter({ has: page.locator('b', { hasText: /^Camera/ }) })
  await expect(cam).toBeVisible()
  await cam.click()
  const move = page.locator('select[aria-label="camera move"]')
  await expect(move).toBeVisible()
  await move.selectOption('pan_left')
  await expect(page.locator('input[aria-label="camera speed"]')).toHaveValue('1')
  await page.screenshot({ path: 'node_modules/.e2e/d156-camera.png' })
  await page.locator('.model-card').filter({ has: page.locator('b', { hasText: /^Wan\b/ }) }).first().click()
  await expect(page.locator('select[aria-label="camera move"]')).toHaveCount(0)
})

test('remappable keys (D72, B2a): the Bin\'s Pin for compare to T is refused (Tag… has it); to J — menu, tooltip and help show J, J pins, C does not, it survives a reload', async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches')
  const openKeys = async () => {
    await page.locator('button[aria-label="app menu"]').click()
    await page.locator('.menu button', { hasText: /^Settings…/ }).click()
    const row = page.locator('.keys-row[data-cmd="bin.item.pin"]')
    await row.scrollIntoViewIfNeeded()
    return row
  }
  const closeSettings = () => page.locator('.modal-backdrop').click({ position: { x: 4, y: 4 } })
  let row = await openKeys()
  await expect(row.locator('.keys-chord')).toHaveText('C')
  await row.locator('.keys-chord').click()
  await expect(row.locator('.keys-chord')).toHaveText('press a key…')
  await page.keyboard.press('t')                                                         // T is Tag…'s — refused, with its name
  await expect(row.locator('.keys-note.error')).toContainText('“Tag…”')
  await expect(row.locator('.keys-chord')).toHaveText('C')
  await row.locator('.keys-chord').click()
  await page.keyboard.press('j')
  await expect(row.locator('.keys-chord')).toHaveText('J')
  await expect(row.locator('.keys-note')).toHaveText('now J')
  await closeSettings()

  const [a, b] = [binTiles(page).nth(10), binTiles(page).nth(11)]
  await a.click({ button: 'right' })                                                     // the tile menu shows J
  await expect(page.locator('.ctx-menu button.item', { hasText: /^Pin for compare/ }).locator('kbd')).toHaveText('J')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ctx-menu')).toHaveCount(0)
  await a.click()
  await expect(page.locator('[data-testid="bin-inspector"] button[aria-label="Pin for compare"]')).toHaveAttribute('title', /\(J\)/)
  await page.keyboard.press('j')                                                          // J pins
  await expect(a.locator('.b-pin')).toHaveText('A')
  await b.click()
  await page.keyboard.press('c')                                                          // C does nothing now
  await page.waitForTimeout(500)
  await expect(b.locator('.b-pin')).toHaveCount(0)
  await page.keyboard.press('?')                                                          // help lists Pin for compare with J
  await expect(page.locator('.cmd-help .row', { hasText: /^Pin for compare/ }).first().locator('kbd')).toHaveText('J')
  await page.keyboard.press('Escape')

  await page.reload()                                                                     // a restart keeps it
  await expect(page.locator('.frame.ui2')).toBeVisible()
  row = await openKeys()
  await expect(row.locator('.keys-chord')).toHaveText('J')
  await expect(row).toHaveClass(/changed/)
  await row.getByRole('button', { name: 'Reset the key of Pin for compare' }).click()
  await expect(row.locator('.keys-chord')).toHaveText('C')
})

test('@mentions (D73, in Sketches since B2a): "@hero walks into @tavern" — both groups give references in the preview, and the job records both at their revisions', async ({ page }) => {
  const tag = Date.now().toString(36)
  const [heroName, tavernName] = [`hero ${tag}`, `tavern ${tag}`]                   // names with a space, as people write them
  const hero = await api<Group>('POST', '/groups', { name: heroName }), tavern = await api<Group>('POST', '/groups', { name: tavernName })
  const free = (await sketchPics(40))
  await api('POST', '/groups/move', { items: free.slice(0, 3).map((a) => ({ kind: 'asset', id: a.id })), to: hero.id })
  await api('POST', '/groups/move', { items: free.slice(3, 5).map((a) => ({ kind: 'asset', id: a.id })), to: tavern.id })
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await col.locator('#gen-sec-model').scrollIntoViewIfNeeded()
  await col.locator('.model-card').filter({ has: page.locator('span', { hasText: /^Klein 4B$/ }) }).click()   // takes 4 references
  await col.locator('#gen-sec-prompt').scrollIntoViewIfNeeded()
  await col.locator('#gen-sec-prompt .segmented button', { hasText: /^Text$/ }).click()
  const ta = page.locator('.text-prompt textarea')
  await ta.fill('')
  await ta.click()
  const mention = async (name: string) => {
    await page.keyboard.type('@')                                                       // typing @ opens the album's groups at the field
    await page.locator('.ctx-menu button.item', { hasText: name }).click()
    await expect(ta).toBeFocused()                                                      // the pick hands the caret back to the field
  }
  await mention(heroName)
  await page.keyboard.type('walks into ')
  await mention(tavernName)
  await expect(ta).toHaveValue(`@${heroName} walks into @${tavernName} `)
  await expect(page.locator('.mention-chips .mchip')).toHaveCount(2)
  await expect(page.locator('.ref-from-mentions .ref-slot')).toHaveCount(4)             // turns: hero, tavern, hero, tavern — the model's 4
  await expect(page.locator('.mchip', { hasText: heroName })).toContainText('2 images')
  // D93 (A3): then each group's images together — hero 1–2, tavern 3–4
  await expect(page.locator('.preview-box')).toContainText(`${heroName} walks into ${tavernName}. Image 1 shows ${heroName}. Image 2 shows ${heroName}. Image 3 shows ${tavernName}.`)
  const go = col.locator('button', { hasText: /^Make \d+ sketch/ })
  await go.click()
  const job = await expect.poll(async () => (await api<{ items: { status: string; recipe: { mentions?: { group_id: string; revision: number; asset_ids: string[] }[] } }[] }>('GET', '/jobs')).items
    .find((j) => j.recipe.mentions?.some((m) => m.group_id === hero.id))?.status, { timeout: 45_000 }).toBe('done')
  void job
  const rec = (await api<{ items: { recipe: { mentions: { group_id: string; revision: number; asset_ids: string[] }[] } }[] }>('GET', '/jobs')).items.find((j) => j.recipe.mentions?.some((m) => m.group_id === hero.id))!.recipe
  for (const g of [hero, tavern]) {
    const m = rec.mentions.find((x) => x.group_id === g.id)!
    expect(m.revision).toBe((await api<{ group: { revision: number } }>('GET', `/groups/${g.id}`)).group.revision)
    expect(m.asset_ids).toHaveLength(2)
  }
  await page.locator('.mchip', { hasText: tavernName }).getByRole('button').click()      // the chip's ×: the name stays as plain text
  await expect(ta).toHaveValue(`@${heroName} walks into ${tavernName} `)
  await expect(page.locator('.mention-chips .mchip')).toHaveCount(1)
})

test('a part whose code fails to load says so and recovers (no blank window, B2a): World\'s Edit refused, then a reload', async ({ page }) => {
  test.setTimeout(150_000)                                                             // the reload + WebGL boot takes long on the CI runners
  const refused = /(EditSuite|WorldEdit)-[\w-]+\.js$/
  await page.route(refused, (r) => r.abort('failed'))                                  // the network refuses Edit's code (the idle preload hits it too)
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await contextChoose(page, binTiles(page).nth(2), 'Open in Edit')
  await expect(page.locator('.w-centre .render-error')).toContainText("Edit's code could not be loaded")
  await expect(page.locator('.render-error')).toHaveCount(1)                          // one explanation, in the middle; the column says one line
  await expect(page.locator('.render-error-line')).toContainText('Edit is not available')
  await expect(page.locator('.frame.ui2 nav.tabs')).toBeVisible()                    // the rest of the app stays
  await expect(page.locator('.dock')).toBeVisible()
  await page.unroute(refused)
  await page.locator('.w-centre .render-error').getByRole('button', { name: 'Reload the app' }).click()   // the browser keeps a failed module: reload
  await expect(page.locator('.frame.ui2')).toBeVisible()
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await contextChoose(page, binTiles(page).nth(2), 'Open in Edit')
  await expect(page.locator('[data-testid="world-edit"] .edit-canvas')).toBeVisible({ timeout: 90_000 })   // the code loads this time
})

test('a new angle (P14, D82; B2a): "New angle…" on a Bin picture opens the sheet with the source, the pad picks the move, the job lands with reangle lineage', async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  const srcId = (await binTiles(page).nth(8).getAttribute('data-id'))!   // pinned by id
  await page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${srcId}"]`).click()
  await page.locator('[data-testid="bin-inspector"] button', { hasText: 'Start from it' }).click()
  await page.locator('.ctx-menu button.item', { hasText: 'The picture from another angle…' }).click()
  const sheet = page.locator('.modal.angle-sheet')                                                    // a sheet over the Bin, no layer switch
  await expect(sheet).toBeVisible()
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^Bin/)
  await expect(sheet.locator('.angle-tab .ref-slot.source img')).toBeVisible()
  await sheet.locator('.angle-pad button[aria-label="Wide"]').click()                             // D90: the moves are icons
  const go = sheet.locator('.foot button.primary', { hasText: /^New angle/ })
  await expect(go).toBeEnabled({ timeout: 15_000 })
  await expect(sheet.locator('.foot .estimate')).toContainText(/Klein/)                        // auto: a framing move runs Klein (D77)
  await go.click()
  await expect(sheet).toHaveCount(0)                                                                  // queueing closes the sheet
  type JobLite = { id: string; status: string; recipe: { kind: string; move?: string }; result: { asset_ids?: string[] } | null }
  const jobOf = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.recipe?.kind === 'reangle')
  await expect.poll(async () => (await jobOf())?.status, { timeout: 45_000 }).toBe('done')
  const job = (await jobOf())!
  expect(job.recipe).toMatchObject({ kind: 'reangle', move: 'wide' })
  expect(job.result?.asset_ids).toHaveLength(1)
  const newest = await api<AssetLite & { parents: string[]; lineage_kind: string | null }>('GET', `/assets/${job.result!.asset_ids![0]}`)
  expect(newest.parents).toEqual([srcId])                                                               // lineage: the source …
  expect(newest.lineage_kind).toBe('reangle')
  const edges = await api<{ parents: { from_id: string; kind: string }[] }>('GET', `/lineage/${newest.id}`)
  expect(edges.parents.map((p) => [p.from_id, p.kind])).toEqual([[srcId, 'reangle']])                   // … and the edge kind
})

test('a sequence (P17, D83 — in Story · Episode since 17 SY4): a fake-engine clip goes on a new lane from the bin, the document saves with its revision, the EDL is written (Episode, B2a)', async ({ page }) => {
  // a fake-engine clip (Performance's image to video, through the API: the scenarios of Performance cover its card)
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const img = await freePicture()
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: img, width: 832, height: 480, frames: 9, fps: 16, prompt_text: 'a sequence' }, stage: false,
    origin: { suite: 'animate', surface: 'clip' } })).jobs[0]
  await expect.poll(async () => (await api<{ items: { id: string; status: string }[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  await openShell(page, 'episode')                                                        // 17 SY4 (D85) → D157: the lane is Episode's
  await expect(page.locator('.seq-bin:not(.shots-bin) .seq-clip-card').first()).toBeVisible({ timeout: 120_000 })    // the clip lands when its proxy is ready (clip.ready)
  await page.locator('.seq-list-head button[title^="New cut"]').click()
  const dialog = page.locator('.modal.ask')
  await dialog.locator('input').fill('Reel one')
  await dialog.locator('button.primary').click()
  await expect(page.locator('.seq-row.active')).toContainText('Reel one')
  await page.locator('.seq-bin:not(.shots-bin) .seq-clip-card button').first().click()    // + : add the clip to the end of the lane
  await expect(page.locator('.cut-clip.k-take')).toHaveCount(1)                           // CE2 (D126): a cut is a FilmCraft project — its tracks, V1 holding the take
  await expect(page.locator('.cut-view img')).toBeVisible()                                // FilmCraft's frame at the playhead
  const thumb = page.locator('.cut-clip .cut-thumbs img').first()                          // C24 frame thumbnails across the block
  await expect(thumb).toBeAttached()
  await expect.poll(() => thumb.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0), { timeout: 15_000 }).toBe(true)
  await expect.poll(async () => (await api<{ items: { name: string; revision: number; clips: unknown[] }[] }>('GET', '/timelines')).items.find((t) => t.name === 'Reel one')?.revision ?? 0, { timeout: 10_000 }).toBeGreaterThanOrEqual(1)
  const tl = (await api<{ items: { id: string; name: string; clips: { out: number }[] }[] }>('GET', '/timelines')).items.find((t) => t.name === 'Reel one')!
  expect(tl.clips).toHaveLength(1)
  await propsTab(page, 'output')                                                             // K9d (D217): the cut's export is Properties' Output tab
  await page.locator('.seq-insp button', { hasText: /^EDL$/ }).click()
  await page.locator('.modal.ask button.primary', { hasText: /^Export anyway$/ }).click()  // the checklist: a plain clip is not a final shot (advisory)
  await expect(page.locator('.seq-insp .hint', { hasText: 'last:' })).toContainText('.edl')
  const exported = await api<{ format: string; text: string; path: string }>('POST', `/timelines/${tl.id}/export`, { format: 'edl' })
  expect(exported.text).toContain('TITLE: Reel one')
  expect(exported.text).toContain('V     C')
  // the draft render: a CPU job that becomes a second clip in the bin, with lineage to the first
  await page.locator('.seq-insp button', { hasText: /^Render draft$/ }).click()
  await expect(page.locator('.seq-bin:not(.shots-bin) .seq-clip-card')).toHaveCount(2, { timeout: 120_000 })
  const clips = await api<{ items: { id: string; model_id: string; frames: number; fps: number; asset_id: string | null }[] }>('GET', '/clips')
  const render = clips.items.find((c) => c.model_id === 'sequence')!
  const source = clips.items.find((c) => c.model_id !== 'sequence')!
  expect(render.frames).toBe(Math.round(tl.clips[0].out * 24 / source.fps))                 // a 16 fps clip takes its duration on the 24 fps lane
  expect(render.fps).toBe(24)
  const asset = await api<{ parents: string[]; lineage_kind: string | null }>('GET', `/assets/${render.asset_id}`)
  expect(asset.lineage_kind).toBe('render')
  expect(asset.parents).toHaveLength(1)
  // RC3: the movie — an MP4 named after the cut in its folder, a Catalogue video (not a clip), Reveal beside it
  await page.locator('.seq-insp button', { hasText: /^Render the movie$/ }).click()
  const movie = page.getByTestId('seq-movie')
  await expect(movie).toContainText('reel-one.mp4', { timeout: 120_000 })
  await expect(movie.locator('span[title]', { hasText: 'reel-one.mp4' })).toHaveAttribute('title', `timelines/${tl.id}/reel-one/reel-one.mp4`)
  await expect(movie.locator('button[title^="Reveal the movie"]')).toBeEnabled()
  await expect(page.locator('.seq-bin:not(.shots-bin) .seq-clip-card')).toHaveCount(2)
  const jobs = await api<{ items: { recipe: { kind: string; movie?: boolean }; result: { asset_ids?: string[]; revision?: number } }[] }>('GET', '/jobs')
  const mj = jobs.items.find((j) => j.recipe.kind === 'render' && j.recipe.movie)!
  const mv = await api<{ kind: string; lineage_kind: string | null; parents: string[]; params: { movie?: boolean } }>('GET', `/assets/${mj.result.asset_ids![0]}`)
  expect([mv.kind, mv.lineage_kind, mv.params.movie, mv.parents.length]).toEqual(['video', 'render', true, 1])
})
test("the cut's tracks (CE2–CE3, D126): a FilmCraft cut shows its every track and FilmCraft's frame; the razor cuts a take, the right-click sets its speed, undo and redo are the cut's own, a ripple trim closes up, a track is renamed from its header; a sound's gain and fade from its right-click, the cut's mix in the viewer; D127: the audio tracks' roles, a strip set from a header and from the Inspector's sliders, an effect added, edited, bypassed and printed; CE4: a preset, a scene's grade, a value, a look, a match, a reset; CE5: a caption added, edited and moved, a marker, the movie as ProRes with its captions (Episode, B2a)", async ({ page }) => {
  test.setTimeout(120_000)
  // a take from the fake engine, on a new cut's V1 (through the API: the bins' + is the sequence scenario's)
  const img = await freePicture()
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  type JobLite = { id: string; status: string; result: { clip_id?: string } }
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: img, width: 832, height: 480, frames: 33, fps: 16, prompt_text: 'tracks clip' }, stage: false, origin: { suite: 'animate', surface: 'clip' } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  const clipId = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.clip_id!
  const name = `Tracks ${Date.now().toString(36)}`
  const tl = await api<{ id: string; revision: number; file: string | null }>('POST', '/timelines', { name })
  expect(tl.file).toBe('cut.fcproj')
  const placed = await api<{ timeline: { revision: number } }>('POST', `/timelines/${tl.id}/place`, { revision: tl.revision, clip_id: clipId, track: 'V1', frame: 0 })
  // CE3: a sound on A2 — a line voiced on the fake runner, its audio placed as music
  const voice = await api<{ id: string }>('POST', '/story/voices', { name: `Tr voice ${name}`, voice: 'af_heart' })
  const vn = await api<{ id: string; revision: number }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `${name} cue`, x: 960, y: 640 })
  await api('PATCH', `/story/flow/nodes/${vn.id}`, { revision: vn.revision, lines: [{ speaker: null, text: 'A short cue.' }] })
  const tts = await api<{ job_ids: string[] }>('POST', `/story/flow/nodes/${vn.id}/lines/0/voice`, { voice_id: voice.id })
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === tts.job_ids[0])?.status, { timeout: 60_000 }).toBe('done')
  const cue = (await api<{ nodes: { id: string; lines: { audio_asset_id: string | null }[] }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === vn.id)!.lines[0].audio_asset_id!
  await api('POST', `/timelines/${tl.id}/place`, { revision: placed.timeline.revision, asset_id: cue, track: 'A2', frame: 0 })
  type Tracks = { video: { name: string; items: { id: number; start: number; duration: number; speed: number }[] }[]; audio: { items: { gain_db: number }[]; transitions: unknown[] }[] }
  const tracks = () => api<Tracks>('GET', `/timelines/${tl.id}/tracks`)
  await openShell(page, 'episode')
  await page.locator('.seq-row', { hasText: name }).click()
  await expect(page.locator('.cut-row')).toHaveCount(5)                                          // V2 V1 · A1 A2 A3
  const takes = page.locator('.cut-clip.k-take')
  await expect(takes).toHaveCount(1)
  await expect(page.locator('.cut-view img')).toBeVisible()                                      // FilmCraft's frame at the playhead
  // the razor: a click in the take cuts it there
  await page.locator('.transport button[title^="Razor tool"]').click()
  const box = (await takes.first().boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(takes).toHaveCount(2)
  // back to Select with its key (the Episode answers the cut's tools), then the right-click: Speed… at 50 %
  await page.keyboard.press('v')
  await expect(page.locator('.transport button[title^="Select tool"]')).toHaveClass(/\bactive\b/)
  await contextChoose(page, takes.first(), 'Speed…')
  await page.locator('.modal.ask input').fill('50')
  await page.locator('.modal.ask button.primary').click()
  await expect(takes.first()).toContainText('50 %')
  // the cut's undo and redo (the transport)
  await page.locator('.transport button[title^="Undo (cut)"]').click()
  await expect(takes.first()).not.toContainText('50 %')
  await page.locator('.transport button[title^="Redo (cut)"]').click()
  await expect(takes.first()).toContainText('50 %')
  // Ripple: the first piece's out edge dragged left — the second piece follows it
  const before = (await tracks()).video[0].items.map((i) => i.start)
  await page.locator('.transport button[title^="Ripple trim tool"]').click()
  const b1 = (await takes.first().boundingBox())!
  await page.mouse.move(b1.x + b1.width - 2, b1.y + b1.height / 2)
  await page.mouse.down()
  await page.mouse.move(b1.x + b1.width - 32, b1.y + b1.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await tracks()).video[0].items[1].start, { timeout: 10_000 }).toBeLessThan(before[1])
  // a track's header: Rename the track…
  await contextChoose(page, page.locator('.cut-head', { hasText: 'Video 2' }), 'Rename the track…')
  await page.locator('.modal.ask input').fill('Inserts')
  await page.locator('.modal.ask button.primary').click()
  await expect(page.locator('.cut-head', { hasText: 'Inserts' })).toHaveCount(1)
  expect((await tracks()).video[1].name).toBe('Inserts')
  // CE3: the sound's right-click — Gain… and Fade in; the cut's mix reaches the viewer
  const sound = page.locator('.cut-clip.k-sound')
  await expect(sound).toHaveCount(1)
  await contextChoose(page, sound, 'Gain…')
  await page.locator('.modal.ask input').fill('-6')
  await page.locator('.modal.ask button.primary').click()
  await expect(sound).toContainText('−6 dB')
  await contextChoose(page, sound, 'Fade in (12 frames)')
  await expect.poll(async () => (await tracks()).audio[1].transitions.length, { timeout: 10_000 }).toBe(1)
  expect((await tracks()).audio[1].items[0].gain_db).toBe(-6)
  await expect(page.getByTestId('cut-mix')).toHaveAttribute('src', /^blob:/, { timeout: 15_000 })
  // D127: a new cut's audio tracks are the roles with Settings › Audio's strips; a header's right-click sets a strip setting and a role
  await expect(page.locator('.cut-head', { hasText: 'Music' })).toContainText('gain −6 dB')
  const fx = page.locator('.cut-head', { hasText: 'Effects' })
  await expect(fx).toContainText('gain −3 dB')
  await contextChoose(page, fx, 'Pan…')
  await page.locator('.modal.ask input').fill('-40')
  await page.locator('.modal.ask button.primary').click()
  await expect(fx).toContainText('70 % L · 30 % R')
  await contextChoose(page, fx, 'Volume…')
  await page.locator('.modal.ask input').fill('+18')
  await page.locator('.modal.ask button.primary').click()
  await expect(fx).toContainText('vol +18 dB')
  type Strip = { audio: { name: string; role: string | null; gain_db: number; volume_db: number; pan: number }[] }
  expect((await api<Strip>('GET', `/timelines/${tl.id}/tracks`)).audio[2]).toMatchObject({ role: 'effects', gain_db: -3, volume_db: 18, pan: -40 })
  await fx.click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: /^Role/ }).hover()
  await page.locator('.ctx-menu .ctx-menu button.item', { hasText: /^Music$/ }).click()
  await expect.poll(async () => (await api<Strip>('GET', `/timelines/${tl.id}/tracks`)).audio[2], { timeout: 10_000 }).toMatchObject({ name: 'Music', role: 'music', gain_db: -6, volume_db: 0, pan: 0 })
  await expect(page.locator('.cut-head', { hasText: 'Music' })).toHaveCount(2)
  // AU2: a header's click shows the track in the Inspector — a slider let go is FilmCraft's value, the role from its list
  await page.locator('.cut-head', { hasText: 'Dialogue' }).click()
  const ti = page.getByTestId('track-inspector')
  await expect(ti).toContainText('dialogue track')
  const width = ti.getByLabel('Dialogue width')
  await width.focus()
  await page.keyboard.press('End')                                                             // the slider's far end, committed on the key's release
  await expect.poll(async () => (await api<Strip & { audio: { width: number }[] }>('GET', `/timelines/${tl.id}/tracks`)).audio[0].width, { timeout: 10_000 }).toBe(200)
  await expect(ti.locator('.strip-val').nth(3)).toHaveText('200 %')
  await ti.getByLabel("the track's role").selectOption('effects')
  await expect.poll(async () => (await api<Strip>('GET', `/timelines/${tl.id}/tracks`)).audio[0], { timeout: 10_000 }).toMatchObject({ name: 'Effects', role: 'effects', gain_db: -3 })
  await expect(page.locator('.cut-head.selected')).toContainText('Effects')
  // AU4: an effect on the sound's track from the Inspector's list (the fake host's two), its window, a bypass; the track prints before the mix
  type Fx = { audio: { chain: { name: string; state: string | null; bypass: boolean }[]; printed: string }[] }
  const fxOf = async () => (await api<Fx>('GET', `/timelines/${tl.id}/tracks`)).audio[1]
  const soundHead = page.locator('.cut-row', { has: page.locator('.cut-clip.k-sound') }).locator('.cut-head')
  await soundHead.click()
  await ti.getByRole('button', { name: 'Add an effect…' }).click()
  const picker = page.getByTestId('fx-picker')
  await expect(picker.locator('.fx-list li')).toHaveCount(2, { timeout: 15_000 })
  await picker.getByLabel('find an effect').fill('tape')
  await expect(picker.locator('.fx-list li')).toHaveCount(1)
  await picker.locator('.fx-list button', { hasText: 'Tape Gain' }).click()
  await expect(ti.getByTestId('fx-chain')).toContainText('Tape Gain')
  await ti.getByRole('button', { name: 'Tape Gain window' }).click()
  await expect.poll(async () => (await fxOf()).chain[0]?.state ?? '', { timeout: 10_000 }).toMatch(/^fx\//)
  await ti.getByLabel('Tape Gain on').click()                                                    // the box follows the cut's answer
  await expect.poll(async () => (await fxOf()).chain[0]?.bypass, { timeout: 10_000 }).toBe(true)
  await expect(ti.getByLabel('Tape Gain on')).not.toBeChecked()
  await ti.getByLabel('Tape Gain on').click()
  await expect(ti.getByLabel('Tape Gain on')).toBeChecked()
  await expect(soundHead).toContainText('1 fx')
  await expect.poll(async () => (await fxOf()).printed, { timeout: 20_000 }).toBe('current')        // the page's mix printed it
  await expect(page.getByTestId('cut-mix')).toHaveAttribute('src', /^blob:/, { timeout: 15_000 })
  // CE4: colour — a preset on a take, its scene's grade (an adjustment layer on the Grade track), a value, a match, a reset
  type Col = { video: { name: string; items: { id: number; kind: string; grade: { look: string; values: Record<string, number>; matched: boolean } | null }[] }[] }
  const col = () => api<Col>('GET', `/timelines/${tl.id}/tracks`)
  await takes.first().click({ position: { x: 6, y: 8 } })
  const gi = page.getByTestId('grade-inspector')
  await expect(gi).toContainText('as shot')
  await gi.getByLabel('apply a preset').selectOption('Golden Dusk')
  await expect.poll(async () => (await col()).video[0].items[0].grade?.values.temperature, { timeout: 10_000 }).toBe(35)
  await expect(takes.first()).toContainText('graded')
  await contextChoose(page, takes.first(), 'Grade its scene')
  await expect(page.locator('.cut-head', { hasText: 'Grade' })).toHaveCount(1)
  await expect(page.locator('.cut-clip.k-adjustment')).toHaveCount(1)
  await expect(page.locator('.cut-clip.k-adjustment')).toHaveClass(/\bselected\b/)
  await expect(gi).toContainText("the scene's grade")
  await gi.getByLabel('exposure').focus()
  await page.keyboard.press('End')
  await expect.poll(async () => (await col()).video.at(-1)!.items[0].grade?.values.exposure, { timeout: 10_000 }).toBe(5)
  await gi.getByLabel('the look').selectOption({ label: 'Teal & Orange' })
  await expect.poll(async () => (await col()).video.at(-1)!.items[0].grade?.look, { timeout: 10_000 }).toBe('builtin:look-teal-orange')
  await takes.nth(1).click({ button: 'right', position: { x: 6, y: 8 } })
  await page.locator('.ctx-menu .item.sub', { hasText: /^Match its colour to/ }).hover()
  await page.locator('.ctx-menu .ctx-menu button.item').first().click()
  await expect.poll(async () => (await col()).video[0].items[1].grade?.matched, { timeout: 10_000 }).toBe(true)
  await expect(takes.nth(1)).toContainText('matched')
  await contextChoose(page, takes.nth(1), 'Reset its colour')
  await expect.poll(async () => (await col()).video[0].items[1].grade, { timeout: 10_000 }).toBeNull()
  // RC2f: the first take leaves its scene's grade — the layer cut away over it, the scene's grade its own Lumetri
  await contextChoose(page, takes.first(), 'Make its grade independent')
  await expect.poll(async () => (await col()).video[0].items[0].grade?.values.exposure, { timeout: 10_000 }).toBe(5)
  await expect.poll(async () => (await col()).video.at(-1)!.items.every((i) => i.kind === 'adjustment'), { timeout: 10_000 }).toBe(true)
  // CE5: a caption at the playhead (the caption row), edited and moved; a marker on the ruler; the movie as ProRes with the captions beside it
  type Cap = { captions: { name: string; captions: { id: number; text: string; start: number }[] }[]; markers: { id: number; name: string; kind: string }[] }
  const capOf = () => api<Cap>('GET', `/timelines/${tl.id}/tracks`)
  await page.keyboard.press('Home')
  const space = page.locator('.cut-tracks')
  await space.click({ button: 'right', position: { x: 600, y: 8 } })
  await page.locator('.ctx-menu button.item', { hasText: /^Add a caption at the playhead…$/ }).click()
  await page.locator('.modal.ask input').fill('Over here.')
  await page.locator('.modal.ask button.primary').click()
  const cap = page.locator('.cut-cap')
  await expect(cap).toHaveCount(1)
  await expect(cap).toContainText('Over here.')
  await contextChoose(page, cap, 'Edit the caption…')
  await page.locator('.modal.ask input').fill('Over there.')
  await page.locator('.modal.ask button.primary').click()
  await expect(cap).toContainText('Over there.')
  await expect(page.getByTestId('caption-text')).toHaveText('Over there.')
  const cb = (await cap.boundingBox())!
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2)
  await page.mouse.down()
  await page.mouse.move(cb.x + cb.width / 2 + 30, cb.y + cb.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => (await capOf()).captions[0].captions[0].start, { timeout: 10_000 }).toBeGreaterThan(0)
  await expect(async () => {                                                 // the page may still be saving the caption's move: its menu then opens greyed, and is opened again
    await page.keyboard.press('Escape')
    await space.click({ button: 'right', position: { x: 600, y: 8 } })
    await page.locator('.ctx-menu button.item', { hasText: /^Add a marker at the playhead…$/ }).click({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  await page.locator('.modal.ask input').fill('check the light')
  await page.locator('.modal.ask button.primary').click()
  await expect(page.locator('.cut-marker:not(.chapter)')).toHaveCount(1)
  await contextChoose(page, page.locator('.cut-marker:not(.chapter)'), 'Delete the marker')
  await expect(page.locator('.cut-marker:not(.chapter)')).toHaveCount(0)
  await propsTab(page, 'output')                                                             // K9d: the movie's format is the Output tab
  await page.screenshot({ path: 'node_modules/.e2e/k9d-episode-output.png' })
  const del = page.getByTestId('delivery')
  await del.getByLabel("the movie's format").selectOption('prores')
  await del.getByRole('checkbox', { name: 'captions burned in' }).check()
  await del.getByLabel('captions beside it').selectOption('srt')
  type MovieJob = { id: string; status: string; recipe: { delivery?: string; burn_captions?: boolean; captions_file?: string | null }; result: { path?: string; captions_file?: string | null } }
  const jobsBefore = (await api<{ items: MovieJob[] }>('GET', '/jobs')).items.map((j) => j.id)
  await page.getByRole('button', { name: 'Render the movie' }).click()
  await expect.poll(async () => (await api<{ items: MovieJob[] }>('GET', '/jobs')).items.find((j) => !jobsBefore.includes(j.id))?.status, { timeout: 60_000 }).toBe('done')
  const movie = (await api<{ items: MovieJob[] }>('GET', '/jobs')).items.find((j) => !jobsBefore.includes(j.id))!
  expect(movie.result.path).toMatch(/\.mov$/)
  expect(movie.result.captions_file).toMatch(/\.srt$/)
})

test("Settings › Audio (D127): the loudness target and a track role's strip are set in the general Settings and saved (B2a)", async ({ page }) => {
  type Audio = { audio: { loudness_lufs: number | null; music: { gain_db: number; volume_db: number; pan: number; width: number } } }
  const before = (await api<Audio>('GET', '/settings')).audio
  await openShell(page, 'bin')
  await page.locator('button[aria-label="app menu"]').click()
  await page.locator('.menu button', { hasText: /^Settings…/ }).click()
  const loud = page.getByLabel('loudness target')
  await loud.scrollIntoViewIfNeeded()
  await expect(loud).toHaveValue(String(before.loudness_lufs))
  await loud.fill('-14')
  await page.getByLabel('music gain').fill('-9')
  await page.getByLabel('music width').fill('140')
  await page.locator('.modal .foot button.primary', { hasText: 'Save' }).click()
  await expect(page.locator('.modal-backdrop')).toHaveCount(0)
  const after = (await api<Audio>('GET', '/settings')).audio
  expect([after.loudness_lufs, after.music.gain_db, after.music.width, after.music.volume_db]).toEqual([-14, -9, 140, 0])
  await api('PUT', '/settings', { audio: before })                                          // the other scenarios' cuts keep the defaults
})

test('a stage (P13 / ST1, D81): a new stage gets a set and a figure from the Library, the Outliner lists them, the document saves and survives a reload (Shots, B2a)', async ({ page }) => {
  await clayShot(page, 'Alley at night')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await libAdd(page, 'blocks', 'block')                                                   // RS8: the preset room retired
  const who = await addCharacter(page)                          // D183: the Figures ＋ lists characters; the figure takes the name
  await section(page, 'scene')
  await expect(page.locator('.outl-row[data-row="object"]')).toHaveCount(2)                                              // D119 (SC1): one outliner — the stage, the objects, the cameras
  await expect(page.locator('.outl-row[data-row="camera"]')).toHaveCount(1)
  await expect(page.locator('.outl-row.active .name')).toHaveText(who.name)                                              // the last added is selected; its editor in the Inspector (C1)
  await expect(page.locator('.w-insp .stage-insp h4')).toContainText(who.name)
  await expect.poll(async () => (await api<{ items: { name: string; revision: number; objects: { kind: string }[] }[] }>('GET', '/stages')).items.find((s) => s.name === 'Alley at night')?.objects.length ?? 0, { timeout: 10_000 }).toBe(2)
  const before = (await api<{ items: { id: string; name: string; revision: number }[] }>('GET', '/stages')).items.find((s) => s.name === 'Alley at night')!
  expect(before.revision).toBeGreaterThanOrEqual(1)
  // camera view shows the framing rectangle; the free view does not (D121 AW4: the camera pill over the viewport looks through)
  await expect(page.locator('.frame-guides')).toHaveCount(0)
  await page.locator('.cam-pill .cam-pill-main').click()
  await expect(page.locator('.frame-guides')).toBeVisible()
  await expect(page.locator('.cam-pill .cam-pill-main')).toContainText('35 mm')
  await page.screenshot({ path: 'node_modules/.e2e/stage-camera-view.png' })                     // a look for the journal: the framing rectangle over the set
  await page.reload()
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^Clay/)                               // C0 (D181): the scene reopens in Clay's layer
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await freeView(page)                                                                                      // reopened through its camera
  await section(page, 'scene')
  await expect(page.locator('.outl-row[data-row="object"]')).toHaveCount(2)
  // D119 (SC1): the camera is an object — its row opens its editor and its body in the free view is clicked to select it
  await page.locator('.outl-row[data-row="camera"]').first().click()
  await expect(page.locator('.w-insp .sel-editor h4')).toContainText('Camera 1')                                          // C1: its editor in the Inspector
  await page.locator('.outl-row[data-row="camera"] .name').first().click()                                               // again: deselected, the Inspector shows the scene's facts
  await expect(page.locator('.sel-editor')).toHaveCount(0)
  await page.locator('.outl-row[data-row="stage"]').click()
  await expect(page.locator('.w-insp .sel-editor')).toContainText('the project format')
  const camId = (await api<{ items: { name: string; cameras: { id: string }[] }[] }>('GET', '/stages')).items.find((s) => s.name === 'Alley at night')!.cameras[0].id
  await page.locator('canvas.stage-canvas').hover()
  const at = await page.evaluate((id) => (window as unknown as { __loom2Stage: { cameraScreen: (id: string) => { x: number; y: number } | null } }).__loom2Stage.cameraScreen(id), camId)
  expect(at).not.toBeNull()
  await page.mouse.click(at!.x, at!.y)
  await expect(page.locator('.w-insp .sel-editor h4')).toContainText('Camera 1')
  // the rotate tool after a camera (the author, 2026-10-22: it moved the object instead): the object's gizmo follows the tool
  const mode = () => page.evaluate(() => (window as unknown as { __loom2Stage: { gizmoMode: () => string } }).__loom2Stage.gizmoMode())
  await page.locator('button.cmd-btn[aria-label^="Rotate"]').first().click()
  await expect.poll(mode).toBe('rotate')                                                                                      // the camera's body turns under Rotate (the author, later that day)
  await page.locator('.outl-row[data-row="object"] .name').first().click()
  await expect.poll(mode).toBe('rotate')
  await page.locator('button.cmd-btn[aria-label^="Move"]').first().click()
  await expect.poll(mode).toBe('translate')
})

test('posing (P13 / ST2, D81): the Poses tab applies a preset, mirrors it, edits one joint by number and saves the pose to the project library (Shots, B2a)', async ({ page }) => {
  await clayShot(page, 'Crossing')
  const dialog = page.locator('.modal.ask')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  const who = await addCharacter(page)                                                           // D183: a character's figure, selectede
  await section(page, 'motion')
  await expect(page.locator('#anim-sec-motion .stage-panel:not(.motion-lib) .head b')).toHaveText(who.name)
  type Doc = { name: string; objects: { kind: string; pose: { preset: string; joints: Record<string, number[]> } | null }[] }
  const figure = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Crossing')?.objects.find((o) => o.kind === 'mannequin')   // the save is debounced: may be absent at first
  const WALK: Record<string, number[]> = { r_shoulder: [22, 0, -6], r_elbow: [0, 0, 0] }                                 // builders.ts POSES.walk (the right arm)
  await libAdd(page, 'poses', 'walk')
  await expect.poll(async () => (await figure())?.pose?.preset, { timeout: 10_000 }).toBe('walk')
  // D121: pose mode by the selected figure's pill over the viewport (the pickers no longer follow the Motion section on screen)
  await page.locator('.pose-pill button').click()
  await expect(page.locator('.pose-pill button')).toHaveClass(/active/)
  // the mouse on the figure: a click on the elbow's picker selects that joint (the rotate gizmo moves there)
  const at = async (what: string) => (await page.evaluate((w) => (window as unknown as { __loom2Stage: { screenOf: (at: string) => { x: number; y: number } | null } }).__loom2Stage.screenOf(w), what))!
  const elbow = await at('r_elbow')
  await page.mouse.click(elbow.x, elbow.y)
  await expect(page.locator('#anim-sec-motion .stage-panel:not(.motion-lib) select').last()).toHaveValue('r_elbow')
  // the author, 2026-10-22: the tool buttons leave the joint alone, and selecting the same figure again keeps it
  await page.locator('button.cmd-btn[aria-label^="Rotate"]').first().click()
  await expect(page.locator('#anim-sec-motion .stage-panel:not(.motion-lib) select').last()).toHaveValue('r_elbow')
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: { gizmoMode: () => string } }).__loom2Stage.gizmoMode())).toBe('rotate')
  await page.evaluate(() => { const w = window as unknown as { __loom2Stage: { select: (id: string) => void; state: () => { current: { objects: { id: string }[] } } } }; w.__loom2Stage.select(w.__loom2Stage.state().current.objects[0].id) })
  await expect(page.locator('#anim-sec-motion .stage-panel:not(.motion-lib) select').last()).toHaveValue('r_elbow')
  // a click on the right hand's handle under Move puts a translate gizmo there (the elbow's rings let the press through to the cube — the
  // viewport check of 2026-11-06); dragging its centre moves the hand, the forearm and upper arm follow (two-bone IK)
  const gizmo = () => page.evaluate(() => (window as unknown as { __loom2Stage: { gizmoMode: () => string } }).__loom2Stage.gizmoMode())
  await page.locator('button.cmd-btn[aria-label^="Move"]').first().click()
  await expect.poll(gizmo).toBe('rotate')                                                                     // the posed elbow keeps its rings under Move
  const hand = await at('r_arm')
  await page.mouse.click(hand.x, hand.y)
  await expect(page.locator('#anim-sec-motion .stage-panel:not(.motion-lib) select').last()).toHaveValue('')
  await expect.poll(gizmo).toBe('translate')
  const goal = { x: hand.x + 28, y: hand.y - 36 }
  await page.mouse.move(hand.x, hand.y); await page.mouse.down(); await page.mouse.move(goal.x, goal.y, { steps: 10 }); await page.mouse.up()
  const left = (j: Record<string, number[]> | undefined) => !!j?.r_shoulder && !!j.r_elbow && (j.r_shoulder.some((v, i) => Math.abs(v - WALK.r_shoulder[i]) > 1) || j.r_elbow.some((v, i) => Math.abs(v - WALK.r_elbow[i]) > 1))
  await expect.poll(async () => left((await figure())?.pose?.joints), { timeout: 10_000 }).toBe(true)                      // the commit writes every joint; the arm left the walk preset
  const ik = (await figure())!.pose!.joints
  expect(Object.keys(ik)).toHaveLength(12)
  const after = await at('r_arm')
  expect(Math.hypot(after.x - goal.x, after.y - goal.y)).toBeLessThan(Math.hypot(hand.x - goal.x, hand.y - goal.y) / 2)    // the hand went to (or toward, if out of reach) the goal
  // the author, 2026-11-06: "every time you make an adjustment on a pose in clay, the focus goes back to the clay shell" — the handle stays on
  // the hand for the next drag; "when switching to rotation, you still get the move arrows" — R on a live hand handle turns its elbow
  await expect.poll(gizmo).toBe('translate')
  await page.keyboard.press('r')
  await expect(page.locator('#anim-sec-motion .stage-panel:not(.motion-lib) select').last()).toHaveValue('r_elbow')
  await expect.poll(gizmo).toBe('rotate')
  const hand2 = await at('r_arm')                                                                             // under Rotate a cube is its elbow, not arrows
  await page.mouse.click(hand2.x, hand2.y)
  await expect.poll(gizmo).toBe('rotate')
  // Mirror writes every joint explicitly; a second mirror is the first pose again, so the two are each other's left / right swap
  await page.locator('.stage-panel button', { hasText: /^Mirror the pose$/ }).click()
  await expect.poll(async () => JSON.stringify((await figure())?.pose?.joints) !== JSON.stringify(ik), { timeout: 10_000 }).toBe(true)
  const m1 = (await figure())!.pose!.joints
  await page.locator('.stage-panel button', { hasText: /^Mirror the pose$/ }).click()
  await expect.poll(async () => JSON.stringify((await figure())?.pose?.joints) !== JSON.stringify(m1), { timeout: 10_000 }).toBe(true)
  const m2 = (await figure())!.pose!.joints
  expect(m1.r_hip[0]).toBe(m2.l_hip[0]); expect(m1.r_hip[1]).toBe(-m2.l_hip[1] || 0); expect(m1.l_shoulder[0]).toBe(m2.r_shoulder[0])
  // one joint by number: the Joint picker then the x field
  await page.locator('#anim-sec-motion .stage-panel:not(.motion-lib) select').last().selectOption('r_elbow')
  const x = page.locator('#anim-sec-motion .stage-panel .vec input').first()                                 // the joint's field (D119 SC1: the figure's editor under its row has vecs too)
  await x.fill('-90'); await x.dispatchEvent('change')
  await expect.poll(async () => (await figure())?.pose?.joints.r_elbow?.[0], { timeout: 10_000 }).toBe(-90)
  // save it to the project's library and see it back as a card
  await page.locator('.stage-panel button', { hasText: /^Save pose/ }).click()
  await dialog.locator('input').fill('crossing step')
  await dialog.locator('button.primary').click()
  await page.locator('.lib-row[data-group="poses"] [data-preset-panel-btn]').click()
  await expect(page.locator('[data-preset-panel] button.preset-icon[aria-label="crossing step"]')).toBeVisible()
  const lib = await api<{ poses: Record<string, { preset: string | null; joints: Record<string, number[]> }> }>('GET', '/stages/poses')
  expect(lib.poses['crossing step'].preset).toBe('walk')
  expect(lib.poses['crossing step'].joints.r_elbow[0]).toBe(-90)
  await page.screenshot({ path: 'node_modules/.e2e/stage-poses.png' })
})

test("the pose editor (AP1b, D141): a crouch stands on the character's feet, the feet pinned stay as the hips turn, Save for ‹character› keeps it in Cast, the crouch preset then takes it, the bench lists it (Shots and World’s Sheet, B2a)", async ({ page }) => {
  test.setTimeout(90_000)
  const name = `Mara ${Date.now().toString(36)}`
  type Pose = { preset: string; joints: Record<string, number[]>; ground: number; pins: Record<string, number[]>; contacts: Record<string, { object_id: string; joint: string | null }>; gaze: { camera: boolean } | null }
  type ProfileLite = { id: string; versions: { id: string; poses: Record<string, Pose> }[] }
  const p = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', appearance: `${name}, a fisher` })
  const st = await api<{ id: string } & Record<string, unknown>>('POST', '/stages', { name: `Quay ${name}` })
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [{ id: 'obj_mara', kind: 'mannequin', name, preset: 'adult', profile_id: p.id, version: null, body: null }] })
  const figure = async () => (await api<{ objects: { pose: Pose | null }[] }>('GET', `/stages/${st.id}`)).objects[0].pose
  await clayOn(page, st.id, `Quay ${name}`)
  await page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: name }) }).click()
  await section(page, 'motion')
  await libAdd(page, 'poses', 'crouch')
  await expect.poll(async () => (await figure())?.ground ?? 0, { timeout: 10_000 }).toBeGreaterThan(0.05)    // AP1a: the crouch's drop onto its feet
  // the pins: both feet from the Pins row's chips
  const pins = page.locator('.lib-row[data-group="pins"]')
  await pins.locator('button[data-end="r_foot"]').click()
  await pins.locator('button[data-end="l_foot"]').click()
  await expect(pins.locator('button[aria-pressed="true"]')).toHaveCount(2)
  await expect.poll(async () => Object.keys((await figure())?.pins ?? {}).sort().join(), { timeout: 10_000 }).toBe('l_foot,r_foot')
  // AP1b, the rest: the right hand pinned and held to the figure's own hips (the Held-to row), the look at the camera (the Looks-at row)
  await pins.locator('button[data-end="r_hand"]').click()
  await page.locator('.lib-row[data-group="contacts"] select[data-end="r_hand"]').selectOption('self:root')
  await expect.poll(async () => (await figure())?.contacts?.r_hand?.object_id ?? null, { timeout: 10_000 }).toBe('self')
  expect((await figure())!.contacts.r_hand.joint).toBe('root')
  await page.locator('.lib-row[data-group="gaze"] select').selectOption('camera')
  await expect.poll(async () => (await figure())?.gaze?.camera ?? false, { timeout: 10_000 }).toBe(true)
  await page.locator('.lib-row[data-group="gaze"]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'node_modules/.e2e/ap1b-contacts-rows.png' })
  await page.locator('.pose-pill button').click()                                                           // Pose: the rings at the pins with the pickers
  const at = async (what: string) => (await page.evaluate((w) => (window as unknown as { __loom2Stage: { screenOf: (at: string) => { x: number; y: number } | null } }).__loom2Stage.screenOf(w), what))!
  const foot = await at('r_leg'), hip0 = (await figure())!.joints.r_hip
  // the hips turned by number: the pinned legs bend to keep the feet where they were
  await page.locator('.stage-panel select:has(option[value="root"])').last().selectOption('root')
  const y = page.locator('#anim-sec-motion .stage-panel .vec input').nth(1)
  await y.fill('30'); await y.dispatchEvent('change')
  await expect.poll(async () => (await figure())?.joints.root?.[1], { timeout: 10_000 }).toBe(30)
  expect((await figure())!.joints.r_hip).not.toEqual(hip0)
  await expect.poll(async () => { const now = await at('r_leg'); return Math.hypot(now.x - foot.x, now.y - foot.y) }, { timeout: 5_000 }).toBeLessThan(3)
  // a look: the figure framed from its right-click, the joint let go (the gizmo away), the rings at the pinned feet
  await page.locator('.stage-panel select:has(option[value="root"])').last().selectOption('')
  await page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: name }) }).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Frame the selection' }).click()
  await page.waitForTimeout(600)
  await page.screenshot({ path: 'node_modules/.e2e/ap1b-pins.png' })
  await page.locator('.lib-row[data-group="pins"]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'node_modules/.e2e/ap1b-pins-row.png' })
  // Save for ‹character›: the character's own crouch
  await page.locator('.stage-panel button', { hasText: `Save for ${name}…` }).click()
  const dialog = page.locator('.modal.ask')
  await expect(dialog.locator('input')).toHaveValue('crouch')
  await dialog.locator('button.primary').click()
  await expect.poll(async () => (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0].poses.crouch?.joints.root?.[1] ?? null, { timeout: 10_000 }).toBe(30)
  {                                                                                                         // AP1b, the rest: the saved pose keeps the hold to its own hips and the look at the camera
    const saved = (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0].poses.crouch
    expect(saved.contacts.r_hand).toEqual({ object_id: 'self', joint: 'root' }); expect(saved.gaze?.camera).toBe(true)
  }
  // a stand, then the crouch preset again: on this character it is its own
  await page.locator('.stage-panel button', { hasText: /^Reset$/ }).click()
  await expect.poll(async () => Object.keys((await figure())?.pins ?? {}).length, { timeout: 10_000 }).toBe(0)
  await libAdd(page, 'poses', 'crouch')
  await expect.poll(async () => (await figure())?.joints.root?.[1], { timeout: 10_000 }).toBe(30)
  expect(Object.keys((await figure())!.pins).sort()).toEqual(['l_foot', 'r_foot', 'r_hand'])
  expect((await figure())!.contacts.r_hand.object_id).toBe('self')
  // the skeleton bench (World's Sheet) lists the character's poses
  await openLibrary(page, 'character', p.id)
  await page.locator('.cast-body button', { hasText: 'body' }).click()                                    // a body of its own (the default adult's)
  await clayTab(page, 'Skeleton')                                                                       // D190 → RS1: Clay's Skeleton part
  await expect(page.locator('.skel-parts [data-group="poses"] [data-pose="crouch"]')).toContainText('its starter pose · 3 pinned')
  await page.locator('.skel-parts [data-group="poses"]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'node_modules/.e2e/ap1b-bench-poses.png' })
})

test('a shot (P13 / ST3, D81): the Shot tab renders the five passes as stage-pass assets on the stage\'s album page, then the fake engine makes a shot with lineage to the clay pass (Shots, B2a)', async ({ page }) => {
  await clayShot(page, 'Courtyard')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await libAdd(page, 'blocks', 'block')                                                   // RS8: the preset room retired
  await addCharacter(page)                                                                       // D183: a character's figure
  await fromStageIn(page)                                                                                     // D121: the frame is made in Image
  await expect(page.locator('.shot-tab .method.active b')).toHaveText('Clay reference')
  await expect(page.locator('.shot-tab .still-foot .estimate')).toContainText(/Klein/, { timeout: 15_000 })      // the preview names the method's model
  type Doc = { id: string; name: string; revision: number; group_id: string | null; passes: { camera_id: string; revision: number; assets: Record<string, string>; keypoints: number[][][]; legend: Record<string, string> }[] }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Courtyard')!
  await page.locator('.shot-tab button', { hasText: /^Render passes$/ }).click()
  await expect.poll(async () => (await doc()).passes.length, { timeout: 30_000 }).toBe(1)
  const d = await doc()
  const entry = d.passes[0]
  expect(Object.keys(entry.assets).sort()).toEqual(['clay', 'depth', 'mask', 'normal', 'pose'])
  expect(entry.keypoints).toHaveLength(1); expect(entry.keypoints[0]).toHaveLength(18)                    // one figure, COCO-18
  expect(Object.keys(entry.legend)).toHaveLength(2)                                                        // the set and the figure
  expect(d.group_id).toBeTruthy()
  const pose = await api<AssetLite & { lineage_kind: string | null; suite: string; params: { pass: string; keypoints: unknown[] }; w: number }>('GET', `/assets/${entry.assets.pose}`)
  expect(pose.lineage_kind).toBe('stage-pass'); expect(pose.suite).toBe('stage'); expect(pose.params.pass).toBe('pose'); expect(pose.w).toBe(1280)
  const pageItems = await api<{ group: { name: string; items: { id: string }[] } }>('GET', `/groups/${d.group_id}`)
  expect(pageItems.group.name).toBe('Stage · Courtyard'); expect(pageItems.group.items.map((i) => i.id).sort()).toEqual(Object.values(entry.assets).sort())
  await expect(page.locator('.shot-tab .ref-slot.source img')).toBeVisible()                                // image 1 shows the clay pass
  await expect(page.locator('.shot-tab .pass-side .hint')).toContainText('current')
  // the shot: Generate ▶ queues the StageShot job with the passes as they are; the fake engine answers; the result carries the lineage
  await page.locator('.shot-tab .shot-prompt').fill('a sunlit courtyard, a woman in a red coat')
  const go = page.locator('.shot-tab .still-foot button.primary', { hasText: /^Render frame/ })
  await expect(go).toBeEnabled({ timeout: 15_000 })
  await go.click()
  await expect(page.locator('.shot-tab .shot-thumb')).toHaveCount(1, { timeout: 45_000 })
  const shots = (await api<{ items: (AssetLite & { parents: string[]; lineage_kind: string | null; origin: { suite: string; surface: string; ref: string } | null; prompt_text: string | null })[] }>('GET', '/assets?suite=stage&sort=created_desc&limit=10')).items.filter((a) => a.lineage_kind === 'stage-shot' && a.origin?.ref === d.id)   // this scene's, not another scenario's
  expect(shots).toHaveLength(1)
  expect(shots[0].parents).toContain(entry.assets.clay)                                                    // lineage: the clay pass — and the figure's character's hero (D93 C8; D183: a figure is a character's)
  expect(shots[0].origin).toMatchObject({ suite: 'stage', surface: 'shot', ref: d.id })
  expect(shots[0].prompt_text).toContain('grey clay blocking'); expect(shots[0].prompt_text).toContain('red coat')
  const edges = await api<{ parents: { from_id: string; kind: string }[] }>('GET', `/lineage/${shots[0].id}`)
  expect(edges.parents.map((p) => [p.from_id, p.kind])).toContainEqual([entry.assets.clay, 'stage-shot'])  // the character's hero rides along as a reference
  await page.screenshot({ path: 'node_modules/.e2e/stage-shot.png' })
})

test('a clip (P13 / ST4, D81): the camera is keyed on the timeline, the depth sequence renders as a video asset, and the fake engine animates the shot through the IC-LoRA on it (Draft\'s One pass, D263)', async ({ page }) => {
  await clayShot(page, 'Dolly')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await addCharacter(page)                                                                       // D183: a character's figure
  // a shot first (the clip starts from it) — D121: made in Image › From a stage
  await fromStageIn(page)
  const go = page.locator('.shot-tab .still-foot button.primary', { hasText: /^Render frame/ })
  await expect(go).toBeEnabled({ timeout: 15_000 })
  await go.click()
  await expect(page.locator('.shot-tab .shot-thumb')).toHaveCount(1, { timeout: 45_000 })
  await page.locator('.shot-tab .shot-thumb').first().click()                                               // the clip starts from this shot
  await expect(page.locator('.shot-tab .shot-thumb.start')).toHaveCount(1)
  // keys: the camera at frame 0, then a move at frame 8 (a keyed camera takes the edit as a key); the range is 0–8 (9 frames = 8n + 1)
  await toLevel(page, 'clay')
  const tl = page.locator('.stage-timeline')
  await tl.locator('button', { hasText: /^Key camera$/ }).click()
  await tl.locator('.frame-field').fill('8'); await tl.locator('.frame-field').dispatchEvent('change')
  await section(page, 'camera')
  const box = (await page.locator('canvas.stage-canvas').boundingBox())!
  await page.mouse.click(box.x + 60, box.y + box.height - 40)                                                // empty floor, bottom-left (the gizmo bar sits top-left; toasts bottom-right, over the viewport since AN1): nothing selected, Selection shows the camera
  await section(page, 'scene')
  await page.locator('.outl-row[data-row="camera"]').first().click()                                        // D119 (SC1): the camera's editor under its row
  await expect(page.locator('.w-insp .stage-insp h4', { hasText: 'Camera 1' })).toBeVisible()            // D95 (AN1): Selection shows the stage, then its active camera
  const z = page.locator('.w-insp .stage-insp .vec input').nth(2)                                           // the camera's position z
  await z.fill('2'); await z.dispatchEvent('change')
  const rangeEnd = tl.locator('.range-field input').nth(1)
  await rangeEnd.fill('8'); await rangeEnd.dispatchEvent('change')
  type Doc = { id: string; name: string; revision: number; range: { start: number; end: number }; keyframes: { camera: Record<string, { frame: number; pos: number[] }[]> }; passes: { guides?: Record<string, { asset_id: string; frames: number; fps: number }> }[] }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Dolly')!
  await expect.poll(async () => { const d = await doc(); const ks = Object.values(d.keyframes.camera)[0] ?? []; return ks.map((k) => k.frame).join(',') + '|' + d.range.end }, { timeout: 10_000 }).toBe('0,8|8')
  expect((Object.values((await doc()).keyframes.camera)[0])[1].pos[2]).toBe(2)
  expect(tl.locator('.key-mark')).toHaveCount(2)
  // the sequence and the clip — D263: Draft's One pass (was Process › Stage clip): the depth sequence through the keyed camera, nine frames as
  // one video asset under the camera's passes entry; the clip through the IC-LoRA on it, with lineage to the guide
  if (env().variant === 'open') return                                                                       // D26: LTX-2.3 is full-only
  await toLevel(page, 'draft')
  await page.locator('[data-testid="draft-none"] [data-starter="one_pass"] .d-starter-go').click()
  const stack = page.locator('[data-testid="draft-stack"]')
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'owed', { timeout: 90_000 })
  await expect.poll(async () => (await doc()).passes[0]?.guides?.depth?.frames ?? 0, { timeout: 60_000 }).toBe(9)
  const guide = (await doc()).passes[0].guides!.depth
  const gasset = await api<AssetLite & { kind: string; lineage_kind: string | null; frames: number | null; fps: number | null; params: { pass: string; keypoints: unknown[] } }>('GET', `/assets/${guide.asset_id}`)
  expect(gasset.kind).toBe('video'); expect(gasset.lineage_kind).toBe('stage-pass'); expect(gasset.frames).toBe(9); expect(gasset.params.pass).toBe('depth-sequence'); expect(gasset.params.keypoints).toHaveLength(9)
  const beforeClip = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'done', { timeout: 120_000 })
  type ClipJob = { id: string; recipe: { kind: string; frames: number; guide?: { kind: string; asset_id?: string } | null } }
  const job = (await api<{ items: ClipJob[] }>('GET', '/jobs')).items.find((x) => !beforeClip.has(x.id) && x.recipe.kind === 'i2v')!
  expect(job.recipe.guide?.kind).toBe('depth'); expect(job.recipe.frames).toBe(9)
  await page.screenshot({ path: 'node_modules/.e2e/stage-clip.png' })
})

test("a pose-driven shot (19 / CN4, D87 → D263): Draft's nodes take the scene's pose sequence on Wan's grid — a Scene sequence (pose) and the picked still into Animate figure — and the fake engine performs it, the sequence rendered by Render the stale (was Process › Stage clip's Animate method)", async ({ page }) => {
  const name = `Perform ${Date.now().toString(36)}`
  await clayShot(page, name)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await addCharacter(page)                                                                       // D183: a character's figure
  await fromStageIn(page)                                                                                     // D121: the frame in Image
  const go = page.locator('.shot-tab .still-foot button.primary', { hasText: /^Render frame/ })
  await expect(go).toBeEnabled({ timeout: 15_000 })
  await go.click()
  await expect(page.locator('.shot-tab .shot-thumb')).toHaveCount(1, { timeout: 45_000 })
  const still = /\/thumbs\/([^/]+)\//.exec((await page.locator('.shot-tab .shot-thumb').first().getAttribute('src'))!)![1]   // the character: the still
  await toLevel(page, 'clay')
  const rangeEnd = page.locator('.stage-timeline .range-field input').nth(1)
  await rangeEnd.fill('8'); await rangeEnd.dispatchEvent('change')                                          // 9 frames: 4n + 1 on Wan's grid
  type Doc = { id: string; name: string; range: { end: number }; passes: { guides?: Record<string, { asset_id: string; frames: number; size: { w: number; h: number } }> }[] }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === name)!
  await expect.poll(async () => (await doc()).range.end, { timeout: 10_000 }).toBe(8)
  // Draft: an empty draft, then the three nodes (the node editor's Add ▾ makes the same)
  await toLevel(page, 'draft')
  await page.locator('[data-testid="draft-none"] [data-starter="empty"] .d-starter-go').click()
  await expect(page.locator('[data-testid="draft-empty-graph"]')).toBeVisible()
  const stageId = (await doc()).id
  const shotOf = async () => (await api<{ items: { id: string; name: string; versions: { stage_id: string | null; draft_graph_id: string | null }[] }[] }>('GET', '/story/shots')).items.find((x) => x.versions[0]?.stage_id === stageId)!
  const gid = (await shotOf()).versions[0].draft_graph_id!
  const g = await api<{ revision: number }>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g.revision, graph: { ...g, nodes: [
    { id: 'still', kind: 'picture_asset', props: { asset_id: still } },
    { id: 'pose', kind: 'scene_sequence', props: { sequence: 'pose' } },
    { id: 'perform', kind: 'animate_figure', props: { prompt: 'she walks' }, inputs: { reference: { node: 'still', out: 'out' }, guide: { node: 'pose', out: 'out' } } },
  ] } })
  const stack = page.locator('[data-testid="draft-stack"]')
  await expect(stack.locator('.d-item')).toHaveCount(3)
  const before = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()            // the pose sequence is rendered in Clay's scene first
  await expect.poll(async () => (await doc()).passes[0]?.guides?.pose?.frames ?? 0, { timeout: 60_000 }).toBe(9)
  await expect(stack.locator('.d-item[data-id="perform"]')).toHaveAttribute('data-state', 'done', { timeout: 120_000 })
  type Job = { id: string; recipe: { kind: string; frames?: number; width: number; height: number; guide?: { kind: string } | null } }
  const job = (await api<{ items: Job[] }>('GET', '/jobs')).items.find((j) => !before.has(j.id) && j.recipe.guide?.kind === 'pose')!
  expect(job).toBeTruthy(); expect(job.recipe.frames).toBe(9)
  expect(job.recipe.width % 16).toBe(0); expect(job.recipe.height).toBe(480)                                // Wan's 480p, on the 16 grid (the sequence is at the scene's size)
})

test('a 3D prop (P18, D84): "Make a 3D prop…" on a tile says its cost, the fake engine answers with a GLB, the mesh asset lands with lineage and a thumbnail, and the Stage library places it (the Bin and Shots, B2a)', async ({ page }) => {
  const srcId = (await sketchPics(6)).at(-1)!.id   // a plain picture in the Sketches (B4)
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${srcId}"]`).click()
  const starts = async () => { await page.locator('[data-testid="bin-inspector"] button', { hasText: 'Start from it' }).click() }
  if (JSON.parse(process.env.LOOM2_E2E ?? '{}').variant === 'open') {                                       // D17 / D26: DINOv3 keeps Pixal3D full-only
    await starts()
    await expect(page.locator('.ctx-menu button.item', { hasText: 'The picture from another angle…' })).toBeEnabled()
    await expect(page.locator('.ctx-menu button.item', { hasText: 'Make a 3D prop…' })).toBeDisabled()         // the entry stays, greyed: no model in this build
    const mc = await api<{ model_id: string | null; why: string | null }>('GET', '/capabilities').then((c) => (c as unknown as { mesh: { model_id: string | null; why: string | null } }).mesh)
    expect(mc.model_id).toBeNull(); expect(mc.why).toContain('DINOv3')
    return
  }
  await starts()
  await page.locator('.ctx-menu button.item', { hasText: 'Make a 3D prop…' }).click()
  const dialog = page.locator('[data-testid="mesh-sheet"]')                                                // RS9 (A13): its run form first
  await expect(dialog.locator('[data-testid="mesh-run-form"]')).toContainText(/Pixal3D/)
  await expect(dialog).toContainText(/min/)                                                                 // the cost, before the job is queued
  await expect(dialog.locator('.run-row[data-field="faces"] input')).toHaveValue('50000')                  // the declared default (T8)
  await page.screenshot({ path: 'node_modules/.e2e/rs9-mesh-sheet.png' })
  await page.locator('[data-testid="mesh-go"]').click()
  type Mesh = AssetLite & { kind: string; parents: string[]; lineage_kind: string | null; thumb_status: string; params: { licences: Record<string, string>; format: string } }
  type JobLite = { id: string; status: string; progress_text: string | null; error: string | null; log_tail: string[]; recipe: { kind: string; asset_id?: string } }
  const jobOf = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.recipe?.kind === 'image_to_mesh' && j.recipe.asset_id === srcId)   // this picture's
  await expect.poll(async () => { const j = await jobOf(); return j ? `${j.status} · ${j.progress_text ?? ''} · ${j.error ?? ''} · ${j.log_tail?.slice(-2).join(' | ') ?? ''}` : 'no job' }, { timeout: 90_000 }).toMatch(/^done/)
  const meshOf = async () => (await api<{ items: Mesh[] }>('GET', '/assets?kind=mesh&sort=created_desc&limit=20')).items.find((x) => x.parents.includes(srcId))
  await expect.poll(async () => (await meshOf())?.thumb_status, { timeout: 30_000 }).toBe('done')
  const m = (await meshOf())!
  expect(m.kind).toBe('mesh'); expect(m.lineage_kind).toBe('image-to-mesh'); expect(m.parents).toEqual([srcId]); expect(m.params.format).toBe('glb')
  expect(Object.keys(m.params.licences)).toContain('dinov3-l')                                              // the weights' licences in the manifest
  expect((await api<{ path: string }>('GET', `/bin/things/${m.id}`)).path).toBe('world/sketches')          // B4: the model lands beside its picture
  // the Stage library lists it; one click places it; the viewport loads the GLB
  await clayShot(page, `Props ${Date.now().toString(36)}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await libAdd(page, 'meshes', '3D model')                                                                // the Scene's Meshes + (proto01_UIcast CF9: named by source)
  await expect(page.locator('.w-insp .stage-insp h4')).toContainText('Mesh 1')
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: { meshes: () => { loaded: string[]; failed: Record<string, string> } } }).__loom2Stage.meshes().loaded.length), { timeout: 15_000 }).toBe(1)
  await expect.poll(async () => (await api<{ params: { thumb_source?: string } }>('GET', `/assets/${m.id}`)).params.thumb_source, { timeout: 15_000 }).toBe('client')   // the viewport's fitted view became the thumbnail
  await page.screenshot({ path: 'node_modules/.e2e/stage-prop.png' })
  // proto01_UIcast CF8: the loose mesh becomes a Cast prop from its editor — the model its, the picture it was made from its hero, the object bound
  await page.locator('.w-insp button[data-verb="cast-prop"]').click()
  await page.locator('.ctx-menu button.item', { hasText: 'New prop…' }).click()
  const ask = page.locator('.modal.ask')
  await ask.locator('input').fill('Lamp')
  await ask.locator('button.primary').click()
  await expect(page.locator('.toast', { hasText: 'Lamp is a World prop' })).toBeVisible()
  type PropLite = { id: string; name: string; cls: string; versions: { model_asset_id: string | null; hero_asset_id: string | null }[] }
  const lamp = async () => (await api<{ items: PropLite[] }>('GET', '/story/profiles')).items.find((p) => p.name === 'Lamp')
  await expect.poll(async () => (await lamp())?.versions[0].model_asset_id, { timeout: 10_000 }).toBe(m.id)
  expect((await lamp())!.cls).toBe('prop')
  await expect.poll(async () => (await lamp())?.versions[0].hero_asset_id, { timeout: 10_000 }).toBe(srcId)
  await expect(page.locator('.outl-group[data-group-rows="props"] .outl-row[data-row="object"]')).toHaveCount(1)   // bound: under Props now
  await expect(page.locator('.outl-group[data-group-rows="meshes"] .outl-row[data-row="object"]')).toHaveCount(0)
})

test('a prop (D110 PS1–PS2, D125): Cast\'s props class lists the props (the old Props link opens it, the characters class hides them); "Make the 3D model…" says its cost, the fake engine\'s GLB lands stood upright as the version\'s model, and the page shows it turning (World’s Sheet and Shots, B2a)', async ({ page }) => {
  test.setTimeout(120_000)
  const img = await freePicture()
  const name = `Crate ${Date.now().toString(36)}`
  const prop = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'prop', hero_asset_id: img, appearance: 'an old wooden slatted crate' })
  await openLibrary(page, 'prop', prop.id)                                                                    // D157: World's Props, the prop's Sheet
  await expect(page.locator('.w-rail-btn[data-rail="prop"]')).toHaveClass(/active/)                           // RS1: World's Props
  await expect(page.locator('[data-testid="world-header"]')).toContainText(name)
  const section = page.locator('[data-testid="world-clay-builder"] .prop-model')
  await expect(section).toBeVisible()
  await expect(section.locator('.model-view.empty')).toBeVisible()
  const make = section.locator('button', { hasText: 'Make the 3D model' })
  if (JSON.parse(process.env.LOOM2_E2E ?? '{}').variant === 'open') {                                       // D128: no image → 3D model under open (E33 owed) …
    await expect(make).toBeDisabled()
    await expect(section.locator('[data-status]')).toContainText('import its model as a GLB')
    await expect(section.locator('button', { hasText: 'Import a 3D model (GLB)' })).toBeEnabled()           // … the import is there in every build
    return
  }
  // RS2 (D197 G2): the run form above the button — the model's tile, the measured defaults; a change is what the job runs and the version keeps
  const form = section.locator('[data-testid="model-run-form"]')
  await expect(form.locator('.model-card.active')).toHaveCount(1)
  await expect(form.locator('[data-field="resolution"] button.active')).toHaveText('1024')
  const faces = form.locator('[data-field="faces"] input')
  await expect(faces).toHaveValue('50000')
  await faces.fill('60000'); await faces.press('Enter')
  await page.screenshot({ path: 'node_modules/.e2e/rs2-model-form.png' })
  await make.click()
  const dialog = page.locator('.modal.ask')
  await expect(dialog).toContainText(/upright/)
  await expect(dialog).toContainText(/min/)                                                                 // the cost, before the job is queued
  await dialog.locator('button.primary').click()
  type Ver = { id: string; model_asset_id: string | null; model_from: string | null }
  const ver = async () => (await api<{ versions: Ver[] }>('GET', `/story/profiles/${prop.id}`)).versions.find((v) => v.id === prop.current)!
  await expect.poll(async () => (await ver()).model_asset_id, { timeout: 90_000 }).not.toBeNull()
  const v = await ver()
  expect((await api<{ versions: { mesh: { faces: number } | null }[] }>('GET', `/story/profiles/${prop.id}`)).versions[0].mesh?.faces).toBe(60000)   // RS2 (Q16): kept on the version
  const meshJob = (await api<{ items: { recipe: { kind: string; asset_id?: string; faces?: number } }[] }>('GET', '/jobs')).items.find((j) => j.recipe.kind === 'image_to_mesh' && j.recipe.faces === 60000)
  expect(meshJob).toBeTruthy()                                                                              // and what the job ran
  const hero = (await api<{ versions: { hero_asset_id: string | null }[] }>('GET', `/story/profiles/${prop.id}`)).versions[0].hero_asset_id
  expect(v.model_from).toBe(hero)                                                                           // made from the hero (no animation reference yet; K36: a copy when the picture had a home)
  const mesh = await api<{ kind: string; params: { upright_deg: number[] | null } }>('GET', `/assets/${v.model_asset_id}`)
  expect(mesh.kind).toBe('mesh'); expect(mesh.params.upright_deg).toEqual([0, 0, 0])                         // the fake's flat triangle needs no turn
  await expect(section.locator('.model-view canvas.model-view-canvas')).toBeVisible({ timeout: 15_000 })
  await expect(section.locator('[data-status]')).toContainText('Clay places it')
  await page.screenshot({ path: 'node_modules/.e2e/prop-model.png' })
  // PS3: Animate's library lists the prop; a click places its model bound to the prop; the viewport loads it; the Outliner names the prop
  await clayShot(page, 'Props scene')
  await libAdd(page, 'props', name)                                                                        // the Scene's Props +
  await expect(page.locator('.w-insp .stage-insp h4')).toContainText(name)
  await expect(page.locator('.stage-insp [aria-label="the mesh\'s prop"] button[aria-pressed="true"]')).toHaveAttribute('aria-label', name)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: { meshes: () => { loaded: string[] } } }).__loom2Stage.meshes().loaded.length), { timeout: 15_000 }).toBe(1)
  await expect(page.locator('.outl-row .bound-tag', { hasText: name })).toBeVisible()
  await expect.poll(async () => {
    const stages = await api<{ items: { name: string; objects: { kind: string; asset_id: string | null; profile_id: string | null }[] }[] }>('GET', '/stages')
    const s = stages.items.find((x) => x.name === 'Props scene')
    return s?.objects.filter((o) => o.kind === 'mesh').map((o) => `${o.profile_id} ${o.asset_id}`).join(',')
  }, { timeout: 10_000 }).toBe(`${prop.id} ${v.model_asset_id}`)                                           // saved bound, with the version's model
})

test('a final shot (D111 PS5a–c): "Make the final shot…" splits a scene into its layers — the plate, a character, a prop, the shadows — and their passes land in a final record at F16; the plate is a Stage shot of the bare set, projected by Stage into its frames; the character layer is performed by Wan Animate and matted by SAM 3; the assembly makes the clip (Shots, B2a)', async ({ page }) => {
  test.setTimeout(240_000)
  const made = await clayShot(page, 'Final scene')
  const dialog = page.locator('.modal.ask')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  // a character with an animation reference, bound to the figure (PS5c performs it)
  const img = await freePicture()
  const who = await api<{ id: string; name: string }>('POST', '/story/profiles', { name: `Fin ${Date.now().toString(36)}`, cls: 'character', hero_asset_id: img, appearance: 'a courier' })
  await api('PUT', `/story/profiles/${who.id}/versions/v1/anim-ref`, { side: 'front', asset_id: img })
  await libAdd(page, 'figures', who.name)                                                        // D183: the figure is the character's from the ＋
  await libAdd(page, 'blocks', 'block')                                                          // RS8: the crate stand-in retired …
  const figId = await page.evaluate(() => (window as unknown as { __loom2Stage: { state: () => { current: { objects: { id: string; kind: string }[] } } } }).__loom2Stage.state().current.objects.find((o) => o.kind === 'mannequin')!.id)
  await page.locator('.sel-editor.stage-insp .kv', { hasText: /^parent/ }).locator('select').selectOption(`hand:${figId}:r_hand`)   // … held in a hand: a layer (D226; a free block is the plate's)
  await expect(page.locator('.sel-editor [data-held]')).toBeVisible()
  await libAction(page, 'lights', /^Add light$/)
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 12))   // half a second: 9 frames at F16
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await expect(dialog).toContainText(/4 layers/)
  await expect(dialog).toContainText(/9 frames/)
  await expect(dialog.locator('[data-choice="plate"] button.active')).toHaveText('projected · chosen: the camera moves little')   // CA3: the camera's travel advises — RS6e: preset, the author's to change
  await page.screenshot({ path: 'node_modules/.e2e/ca3-make-confirm.png' })
  await dialog.locator('button.primary').click()
  await finalRows(page)
  await expect(page.locator('.final-section .final-row')).toBeVisible({ timeout: 60_000 })
  type Fin = { id: string; frames: number; rate: number; stage_id: string; layers: { id: string; kind: string; method: string; passes: Record<string, number>; keypoints: boolean; status: string }[] }
  const stages = await api<{ items: { id: string; name: string }[] }>('GET', '/stages')
  const stage = stages.items.find((s) => s.name === 'Final scene')!
  const fin = (await api<{ items: Fin[] }>('GET', `/finals?stage_id=${stage.id}`)).items[0]
  expect(fin.frames).toBe(9); expect(fin.rate).toBe(16)
  expect(fin.layers.map((l) => `${l.kind}/${l.method}`)).toEqual(['plate/projected', 'figure/move', 'prop/rendered', 'shadows/stage'])
  expect(fin.layers.every((l) => Object.values(l.passes).every((n) => n === 9) && l.status === 'passes')).toBe(true)
  expect(fin.layers[1].keypoints).toBe(true)                                                                // the figure's keypoints, for where it starts
  const r = await fetch(`http://127.0.0.1:${env().port}/finals/${fin.id}/layers/${fin.layers[1].id}/pose/0`, { headers: { 'X-Loom-Token': env().token } })
  expect(r.status).toBe(200); expect(r.headers.get('content-type')).toContain('image/png')
  await expect(page.locator('.final-section .final-layers li')).toHaveCount(4)
  // PS5b: the plate — a Stage shot of the bare set on the fake engine, then Stage projects it along the camera path into the layer's frames
  await page.locator('.final-section li[data-kind="plate"] button', { hasText: 'Make the plate' }).click()
  type Lay = { id: string; status: string; still_asset_id: string | null; frames_done: number; job_ids: string[] }
  const plateOf = async () => (await api<{ layers: Lay[] }>('GET', `/finals/${fin.id}`)).layers.find((l) => l.id === 'plate')!
  await expect.poll(async () => { const p = await plateOf(); return `${p.status} ${p.frames_done}` }, { timeout: 60_000 }).toBe('done 9')
  const plate = await plateOf()
  expect(plate.still_asset_id).toBeTruthy(); expect(plate.job_ids).toHaveLength(1)
  const job = (await api<{ items: { id: string; recipe: { kind: string; prompt_text: string } }[] }>('GET', '/jobs')).items.find((j) => j.id === plate.job_ids[0])!
  expect(job.recipe.kind).toBe('stage_shot'); expect(job.recipe.prompt_text).toMatch(/^The place is empty/)   // U4d (F38): the lead names no room
  const pf = await fetch(`http://127.0.0.1:${env().port}/finals/${fin.id}/layers/plate/frames/8`, { headers: { 'X-Loom-Token': env().token } })
  expect(pf.status).toBe(200)
  await expect(page.locator('.final-section li[data-kind="plate"] .status')).toHaveText(/done · 9 frames/)
  await expect(page.locator('.final-section li[data-kind="plate"] img.still')).toBeVisible()
  // CA3 (D130): the plate's method on its row — generated along the path from the same still (LTX-2.3 on the bare set's depth, the fake engine)
  const chip = page.locator('.final-section li[data-kind="plate"] .plate-method')
  await expect(chip).toHaveText(/projected/)                                                              // the camera does not move: projected
  await chip.click()
  if (env().variant === 'open') {                                                                           // D26: LTX-2.3 is full-only — offered, not runnable
    await expect(page.locator('.ctx-menu button.item', { hasText: /^Generate it along the path \(no depth-guided video model here\)$/ })).toBeDisabled()
    await page.mouse.click(1100, 700)
  } else {
    await page.locator('.ctx-menu button.item', { hasText: /^Generate it along the path$/ }).click()
    type Gen = Lay & { method: string; clip_id: string | null }
    await expect.poll(async () => { const p = await plateOf() as Gen; return `${p.method} ${p.status} ${p.frames_done} ${!!p.clip_id}` }, { timeout: 60_000 }).toBe('generated done 9 true')
    const ltxId = (await plateOf()).job_ids.at(-1)
    const ltx = (await api<{ items: { id: string; recipe: { kind: string; guide?: { kind: string } | null; start_asset: string; frames: number } }[] }>('GET', '/jobs')).items.find((j) => j.id === ltxId)!
    expect(ltx.recipe.kind).toBe('i2v'); expect(ltx.recipe.guide?.kind).toBe('depth'); expect(ltx.recipe.start_asset).toBe(plate.still_asset_id); expect(ltx.recipe.frames).toBe(9)
    await expect(chip).toHaveText(/along the path/)
    await expect(page.locator('.final-section li[data-kind="plate"] .status')).toHaveText(/done · 9 frames/)
    await page.screenshot({ path: 'node_modules/.e2e/ca3-plate-method.png' })
  }
  // CA4: the batch plan before the performance — one batch owed, its cost; the final's line offers to stage the performances
  await expect(page.locator('.final-section li[data-kind="figure"] [data-batch="0"]')).toHaveClass(/b-owed/)
  await expect(page.locator('.final-section [data-plan] .hint')).toContainText(/owe ≈ \d+ min/)
  await expect(page.locator('.final-section [data-stage-runs]')).toBeVisible()
  // PS5c: the character layer — its reference (the anim ref; not keyable off a plain ground here, so padded), Wan Animate on the fake engine, one batch of 9
  // RS6d (A31): its performance's form — the pose's strength and the words set, the take run with them and kept on the layer
  await page.locator('.final-section li[data-kind="figure"] .perform-settings').click()
  const perfForm = page.locator('.final-section [data-testid="perform-form"]')
  await expect(perfForm).toBeVisible()
  await perfForm.locator('[data-field="pose_strength"] input').fill('0.8'); await perfForm.locator('[data-field="pose_strength"] input').press('Enter')
  await perfForm.locator('[data-field="tail"] input').fill('she walks to the gate, plain background, static camera.'); await perfForm.locator('[data-field="tail"] input').press('Enter')
  await perfForm.locator('button', { hasText: 'Perform with these' }).click()
  type Fig = Lay & { batches: { k: number; job_id: string; clip_id: string | null }[]; guide_asset_id: string | null; reference_asset_id: string | null; perform: { pose_strength: number; tail: string } | null }
  const figOf = async () => (await api<{ layers: Fig[] }>('GET', `/finals/${fin.id}`)).layers.find((l) => l.id === fin.layers[1].id)!
  await expect.poll(async () => { const p = await figOf(); return `${p.status} ${p.frames_done}` }, { timeout: 60_000 }).toBe('done 9')
  const fig = await figOf()
  expect(fig.batches).toHaveLength(1); expect(fig.batches[0].clip_id).toBeTruthy(); expect(fig.guide_asset_id).toBeTruthy()
  const perf = (await api<{ items: { id: string; recipe: { kind: string; guide: { kind: string; strength?: number }; chain: { offset: number } | null; frames: number } }[] }>('GET', '/jobs')).items.find((j) => j.id === fig.batches[0].job_id)!
  expect(perf.recipe.guide.kind).toBe('pose'); expect(perf.recipe.chain?.offset).toBe(0); expect(perf.recipe.frames).toBe(9)
  expect((perf.recipe.guide as { strength: number }).strength).toBe(0.8)                                       // RS6d: the form's, run …
  expect(fig.perform).toMatchObject({ pose_strength: 0.8, tail: 'she walks to the gate, plain background, static camera.' })   // … and kept on the layer
  await expect(page.locator('.final-section li[data-kind="figure"] button', { hasText: /^Re-take$/ })).toBeVisible()
  await expect(page.locator('.final-section li[data-kind="figure"] [data-batch="0"]')).toHaveClass(/b-done/, { timeout: 15_000 })   // CA4: the plan follows
  const matteJob = async () => (await api<{ items: { id: string; kind: string; status: string }[] }>('GET', '/jobs')).items.find((j) => fig.job_ids.includes(j.id) && j.kind === 'matte_sequence')
  await expect.poll(async () => (await matteJob())?.status, { timeout: 15_000 }).toBe('done')               // PS5d: SAM 3 on the layer's frames, by itself (it lands after the batch)
  // RS6g (A32): the matte's own settings — what SAM 3 looks for and how sure, run again and kept on the layer
  const mf = page.locator('.final-section [data-matte-fields]')
  await mf.locator('[data-testid="matte-rack-toggle"]').click()                                          // D238: the matte's check, sent with it
  await mf.locator('[data-testid="matte-rack"] [data-field="stray_ratio"] input').fill('3'); await mf.locator('[data-testid="matte-rack"] [data-field="stray_ratio"] input').press('Enter')
  await mf.locator('input[aria-label="what the matte looks for"]').fill('a woman in a coat')
  await mf.locator('button', { hasText: 'Matte it again with these' }).click()
  await expect.poll(async () => (await api<{ layers: (Lay & { matte: { text: string } | null })[] }>('GET', `/finals/${fin.id}`)).layers.find((l) => l.id === fin.layers[1].id)!.matte?.text ?? null, { timeout: 10_000 }).toBe('a woman in a coat')
  await expect.poll(async () => (await api<{ layers: (Lay & { matte: { stray_ratio: number } | null })[] }>('GET', `/finals/${fin.id}`)).layers.find((l) => l.id === fin.layers[1].id)!.matte?.stray_ratio ?? null, { timeout: 15_000 }).toBe(3)
  // D125 (A1, WB1/WB2): a Story shot on the final's camera — the final was made without the For chip, so its clips follow the camera
  const linked = { id: made.shot }                                                                          // Shots makes the final for the shot itself (no link by camera, D157)
  // PS5e: the assembly — the layers composited into a clip on the final
  await page.locator('.final-section .final-foot button', { hasText: 'Assemble the shot' }).click()
  type Done = { clip_id: string | null; assembly: { frames: number; conform?: string } | null }
  await expect.poll(async () => (await api<Done>('GET', `/finals/${fin.id}`)).clip_id, { timeout: 60_000 }).toBeTruthy()
  const done = await api<Done>('GET', `/finals/${fin.id}`)
  expect(done.assembly?.frames).toBe(9)
  type ShotLite = { versions: { clip_id: string | null; takes: { kind: string; id: string }[] }[] }
  await expect.poll(async () => (await api<ShotLite>('GET', `/story/shots/${linked.id}`)).versions[0].takes.map((t) => t.id), { timeout: 15_000 }).toContain(done.clip_id)
  expect((await api<ShotLite>('GET', `/story/shots/${linked.id}`)).versions[0].clip_id).toBeNull()        // the assembly is a take, never the clip by itself
  const clip = await api<{ frames: number; fps: number }>('GET', `/clips/${done.clip_id}`)
  expect([`${clip.frames}@${clip.fps}`]).toContain(done.assembly?.conform ? '13@24' : '9@16')                // RIFE when the local tool is there (D27)
  await expect(page.locator('.final-section [data-play]')).toBeVisible()
  // AE1 / AP1 thin (D114): the composition (an EffectCraft project beside the final — the fake session), scrubbed at the Final level, rendered
  await page.locator('.final-section [data-compose]').click()
  await expect(page.locator('.final-section [data-comp-rev]')).toHaveText(/composition · revision 0/)
  type Comp = { revision: number; stack: string[]; clip_id: string | null; layers: { id: string }[] }
  const comp = await api<Comp>('GET', `/finals/${fin.id}/composition`)
  expect(comp.layers.map((l) => l.id)).toEqual(['plate', 'shadows', ...comp.stack])
  await page.screenshot({ path: 'node_modules/.e2e/d121-performance-final-shot.png' })                  // D121: a look for the author — Performance's Final shot card
  await page.locator('.final-section [data-open-final]').click()
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()                                     // PO0 (D204): the composition opens in Post
  await expect.poll(() => new URL(page.url()).hash).toBe(`#post/${linked.id}`)
  await expect(page.locator('#anim-sec-shot .final-pick.active')).toContainText(fin.name)                  // D121: the Final level's own column — the final open
  await expect(page.locator('#anim-sec-performance')).toHaveCount(0)                                        // and nothing of the other levels
  await expect(page.locator('.final-viewer img.final-frame')).toBeVisible()
  await expect(page.locator('.final-viewer .final-chip')).toHaveText(/^\d+ %$/)                           // the number alone (UX9 U2)
  await page.locator('.final-viewer .frame-field').fill('4')                                               // D121 (AW2): the one transport's frame field
  await expect(page.locator('.final-viewer .counter')).toHaveText(/^frame 4 \//)
  await expect.poll(async () => page.locator('.final-viewer img.final-frame').getAttribute('data-side'), { timeout: 10_000 }).toBe('full')   // at rest: the full frame
  await page.screenshot({ path: 'node_modules/.e2e/d121-final.png' })                                     // D121: the Final level with its composition open
  // AE2: the editor — Layers and Properties in the column; each edit one engine command, the viewer following the new revision
  await expect(page.locator('[data-testid="post-viewer"] .final-lanes .tl-row.lane')).toHaveCount(5)                       // the character, her matte, the prop, the shadows, the plate
  const row = (name: RegExp) => page.locator('[data-testid="post-viewer"] .final-lanes .tl-row.lane').filter({ has: page.locator('.lane-name', { hasText: name }) })   // by the name, not the selects' options
  await row(/^Shadows$/).locator('button.sw[title^="Video"]').click()
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 1/)
  const figName = fin.layers[1].name                                                                        // the figure's layer carries the Stage figure's name (her matte is "… · matte")
  await row(new RegExp(`^${figName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)).locator('.lane-name').click()   // its name on its lane (PO0: the stack is the timeline)
  const editor = page.locator('[data-testid="post-inspector"] .layer-editor')                                 // UX9 U1: the editor under the selected row
  await expect(page.locator('[data-testid="post-viewer"] .final-lanes .tl-row.lane.selected .lane-name')).toHaveText(figName)
  await expect(editor.locator('.segmented button[aria-pressed="true"]')).toHaveText('Properties')
  const opacity = editor.locator('.prop-row[data-path="transform/opacity"] input')
  await expect(opacity).toHaveValue('100')
  await opacity.fill('50')
  await opacity.press('Enter')
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 2/)
  await editor.locator('.prop-row[data-path="transform/opacity"] button.key').click()                     // a keyframe at the playhead (frame 4)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 3/)
  await expect(editor.locator('.prop-row[data-path="transform/opacity"] ul.keys li')).toHaveCount(1)
  await page.locator('[data-testid="post-strip"] .verbs button[title^="Undo"]').click()
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 4/)
  await expect(editor.locator('.prop-row[data-path="transform/opacity"] ul.keys li')).toHaveCount(0)
  await page.locator('[data-testid="post-strip"] .verbs button[title^="Undo"]').click()
  await expect(opacity).toHaveValue('100')
  // AE2c: a rectangle mask drawn on the frame with the tool, its outline over the frame (UX9 U3); AE2d: the layer's out trimmed to the playhead, the lanes
  await editor.locator('.segmented button', { hasText: 'Masks' }).click()
  await editor.locator('.verbs button[title^="Mask: rectangle"]').click()
  await expect(page.locator('.final-viewer .final-view')).toHaveClass(/masking/)                                    // the tool is on: the frame takes the clicks, not a mask's path
  const box = (await page.locator('.final-viewer img.final-frame').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.7, { steps: 6 })
  await page.mouse.up()
  await expect(editor.locator('.comp-mask-list li')).toHaveCount(1)
  await expect(page.locator('.final-viewer svg.mask-overlay g.mask.selected path:not(.hit)')).toHaveCount(1)   // drawn on the frame, selected (K116: .hit is its wide pick line)
  await expect(page.locator('.final-viewer svg.mask-overlay g.mask.selected circle.vertex')).toHaveCount(4)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 6/)
  // a shape from points (the pen): three clicks, the first point again closes it
  await editor.locator('.verbs button[title^="Mask: pen"]').click()
  await expect(page.locator('.final-viewer .final-view')).toHaveClass(/masking/)                                    // the tool is on: the frame takes the clicks, not a mask's path
  for (const [fx, fy] of [[0.7, 0.2], [0.9, 0.3], [0.8, 0.6]]) await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
  await expect(page.locator('.final-viewer svg.mask-overlay g.mask.drawing circle')).toHaveCount(3)
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.2)
  await expect(editor.locator('.comp-mask-list li')).toHaveCount(2)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 7/)
  await editor.locator('.comp-mask-list li').nth(1).locator('button[title^="Remove"]').click()
  await expect(editor.locator('.comp-mask-list li')).toHaveCount(1)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 8/)
  // D116: the masks filled instead of outlined; a mask from the layer's content (her matte), keyed over the shot; followed by the tracker; an Object Matte by a click
  await editor.locator('.verbs button[title^="Mask fill"]').click()
  await expect(page.locator('.final-viewer svg.mask-overlay')).toHaveAttribute('data-view', 'fill')
  await editor.locator('.verbs button[title^="Mask fill"]').click()
  await expect(page.locator('.final-viewer svg.mask-overlay')).toHaveAttribute('data-view', 'lines')
  await editor.locator('.verbs button[title^="Mask: from the layer"]').click()
  await expect(editor.locator('.comp-mask-list li')).toHaveCount(2)
  await expect(editor.locator('.comp-mask-list li').nth(1)).toHaveAttribute('data-animated', 'true')                 // keyed on every frame: it follows
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 9/)
  const settled = () => expect(page.locator('.final-viewer')).not.toHaveAttribute('data-editing', 'true')          // the edit's reloads done: the next command is not dropped
  await settled()
  await editor.locator('.comp-mask-list li').nth(0).locator('button[title^="Follow the motion"]').click()            // the rectangle tracked from the playhead
  await expect(editor.locator('.comp-mask-list li').nth(0)).toHaveAttribute('data-animated', 'true')
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 10/)
  await settled()
  await editor.locator('.verbs button[title^="Mask: object"]').click()
  await expect(page.locator('.final-viewer .final-view')).toHaveClass(/masking/)                                    // the tool is on: the frame takes the clicks, not a mask's path
  const pic = (await page.locator('.final-viewer img.final-frame').boundingBox())!
  await page.locator('.final-viewer img.final-frame').click({ position: { x: pic.width * 0.5, y: pic.height * 0.5 } })   // the frame itself: waits until no toast covers the point
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 11/)
  await editor.locator('.segmented button', { hasText: 'Effects' }).click()
  await expect(editor.locator('.comp-effect-list li')).toHaveCount(1)                                                 // the Object Matte is an effect on the layer
  await expect(editor.locator('.comp-effect-list li').first()).toContainText('Object Matte')
  await editor.locator('.comp-effect-list li button[title^="Remove"]').click()
  await expect(editor.locator('.comp-effect-list li')).toHaveCount(0)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 12/)
  await editor.locator('.segmented button', { hasText: 'Masks' }).click()
  await editor.locator('.comp-mask-list li').nth(1).locator('button[title^="Remove"]').click()
  await expect(editor.locator('.comp-mask-list li')).toHaveCount(1)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 13/)
  await page.locator('[data-testid="post-strip"] .verbs button[title^="Trim out to the playhead"]').click()   // at frame 4: out = 5 / 16 s
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 14/)
  type CompLayer = { id: number; name: string; out: number }
  const trimmed = (await api<{ items: CompLayer[] }>('GET', `/finals/${fin.id}/composition/layers`)).items.find((l) => l.name === figName)!
  expect(trimmed.out).toBeCloseTo(5 / 16, 5)
  await expect(page.locator('.final-viewer .final-lanes .lane')).toHaveCount(5)
  // AE3: an effect from the curated tiles on the selected layer, a dial set, Before toggled (nothing saved), the effect removed
  await editor.locator('.segmented button', { hasText: 'Effects' }).click()
  await editor.locator('.fx-tile[data-effect="Gaussian Blur"]').click()
  await expect(editor.locator('.comp-effect-list li')).toHaveCount(1)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 15/)
  const blur = editor.locator('.comp-effect-list li .dial[data-param="effects/#1/blurriness"] input')
  await blur.fill('4')
  await blur.press('Enter')
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 16/)
  await page.locator('.final-transport button[title^="Before"]').click()
  await expect(page.locator('.final-viewer img.final-frame')).toHaveAttribute('data-before', 'true')
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 16/)                 // nothing saved
  await page.locator('.final-transport button[title^="Before"]').click()
  await expect(page.locator('.final-viewer img.final-frame')).not.toHaveAttribute('data-before', 'true')
  await editor.locator('.comp-effect-list li button[title^="Remove"]').click()
  await expect(editor.locator('.comp-effect-list li')).toHaveCount(0)
  // D118 (AE4a): a pass on the layer — Clean up queued (the fake engine answers the frames), its take lands as the layer's source and the
  // composition follows; the original shown again; the take dropped
  await editor.locator('.segmented button', { hasText: 'Passes' }).click()
  await editor.locator('.pass-tile[data-pass="cleanup"]').click()
  await expect(editor.locator('[data-pass-model]')).not.toHaveText('not in this build')                    // RS6f (A33): the model it runs on, said
  await expect(editor.locator(`input[aria-label="the pass's words"]`)).toHaveAttribute('placeholder', /sharp and clean/)   // its own sentence, shown
  await editor.locator(`input[aria-label="the pass's words"]`).fill('the same street, sharp hands')
  await expect(editor.locator('.pass-tile[data-pass="creative"]')).toHaveText('Creative')                    // K1d: the tiles are PassBody's declared choices
  await editor.screenshot({ path: 'node_modules/.e2e/k1d-passes.png' })
  await editor.locator('.verbs button[title^="Run the pass"]').click()
  await expect.poll(async () => (await api<{ items: { kind: string; status: string }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'layer_pass').map((j) => j.status).join(','), { timeout: 90_000 }).toBe('done')
  expect((await api<{ items: { kind: string; recipe: { prompt_text?: string } }[] }>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass')!.recipe.prompt_text).toBe('the same street, sharp hands')
  await expect(editor.locator('.take-list li[data-take^="take_"]')).toHaveCount(1, { timeout: 15_000 })
  await expect(editor.locator('.take-list li[data-take^="take_"]')).toHaveClass(/shown/)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 18/, { timeout: 15_000 })   // the composition took the layer's new source (the effect's removal was 17)
  await settled()
  await editor.locator('.take-list li[data-take="original"] button[title^="Show the original"]').click()
  await expect(editor.locator('.take-list li[data-take="original"]')).toHaveClass(/shown/)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 19/)
  await settled()
  await editor.locator('.take-list li[data-take^="take_"] button[title^="Drop"]').click()
  await expect(editor.locator('.take-list li[data-take^="take_"]')).toHaveCount(0)
  // D118 (AE4c): the Face pass — the head tracked from the figure's keypoints, one Animate batch on the fake engine (9 frames), the take
  // "the head" shown with her matte following; Lip-sync waits for a line on the layer; the take dropped
  await expect(editor.locator('.pass-tile[data-pass="lipsync"]')).toBeDisabled()
  await expect(editor.locator('.verbs label', { hasText: 'strength' })).toHaveCount(1)
  await editor.locator('.pass-tile[data-pass="face"]').click()
  await expect(editor.locator('.verbs label', { hasText: 'strength' })).toHaveCount(0)                   // no strength for the face pass
  await editor.locator('.verbs button[title^="Run the pass"]').click()
  await expect.poll(async () => (await api<{ items: { kind: string; status: string; recipe: { preset: string } }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'layer_pass' && j.recipe.preset === 'face').map((j) => j.status).join(','), { timeout: 90_000 }).toBe('done')
  await expect(editor.locator('.take-list li[data-take^="take_"]')).toHaveCount(1, { timeout: 15_000 })
  await expect(editor.locator('.take-list li[data-take^="take_"]')).toHaveClass(/shown/)
  await expect(editor.locator('.take-list li[data-take^="take_"] .name')).toContainText('Face')
  await expect(editor.locator('.take-list li[data-take^="take_"] .name')).toContainText('the head')
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 20/, { timeout: 15_000 })   // the composition took the take (and her matte)
  await settled()
  await editor.locator('.take-list li[data-take^="take_"] button[title^="Drop"]').click()
  await expect(editor.locator('.take-list li[data-take^="take_"]')).toHaveCount(0)
  await expect(page.locator('.final-viewer [data-comp-state]')).toHaveText(/revision 21/)
  await settled()
  // D118 (AE4b): the line picker — this shot has no voiced line, so the menu says so
  await page.locator('[data-testid="post-strip"] button[data-attach-line]').click()
  await expect(page.locator('.ctx-menu')).toContainText('No voiced line in this shot')
  await page.locator('[data-testid="post-strip"] button[data-attach-line]').click()                // a second press on the opener closes it
  await expect(page.locator('.ctx-menu')).toHaveCount(0)
  await page.waitForTimeout(600)                                                                   // … and it stays closed: the lines are read before it opens, so it used to come back
  await expect(page.locator('.ctx-menu')).toHaveCount(0)
  // D118 (AE4e): a processing layer — Clean up over the stack from Mara's layer down (the fake CLI renders it apart, the fake engine
  // answers the pass), brought in above her on sync; its row reads the record in Passes; removed
  await expect(editor.locator('.segmented[data-scope] button', { hasText: 'everything below' })).toBeVisible()
  await editor.locator('.segmented[data-scope] button', { hasText: 'everything below' }).click()
  await expect(editor.locator('.comp-passes')).toHaveAttribute('data-scope', 'below')
  await expect(editor.locator('.pass-tile[data-pass="face"]')).toBeEnabled()                                    // D208: Face over everything below, on a person picked
  await expect(editor.locator('.pass-tile[data-pass="lipsync"]')).toBeDisabled()                                // … Lip-sync not yet (PO5c)
  await editor.locator('.pass-tile[data-pass="cleanup"]').click()
  await editor.locator('.verbs button[title^="Run the pass"]').click()
  await expect.poll(async () => (await api<{ items: { kind: string; status: string; recipe: { scope?: string } }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'layer_pass' && j.recipe.scope === 'below').map((j) => j.status).join(','), { timeout: 90_000 }).toBe('done')
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"] .lane-name')).toHaveCount(1, { timeout: 15_000 })
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"] .lane-name')).toContainText('Processed · Clean up')
  await settled()
  const procLanes = page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"]')
  const belowDone = async () => (await api<{ items: { kind: string; status: string; recipe: { scope?: string } }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'layer_pass' && j.recipe.scope === 'below' && j.status === 'done').length
  await procLanes.locator('.lane-name').click()
  await expect(editor.locator('.comp-processing')).toBeVisible()
  await expect(editor.locator('.comp-processing')).not.toHaveAttribute('data-stale', 'true')
  // PO2a (D204, R1): Run again is a second attempt above the first — the first kept, its eye off
  await editor.locator('.comp-processing .verbs button[title^="Run again"]').click()
  await expect.poll(belowDone, { timeout: 90_000 }).toBe(2)
  await expect(procLanes).toHaveCount(2, { timeout: 15_000 })
  await expect(procLanes.first().locator('.lane-name')).toContainText('Clean up #2')
  await expect(procLanes.nth(1).locator('.lane-sw button.sw').first()).toHaveAttribute('aria-pressed', 'false')
  await settled()
  // R3: a next step from the newest — over it and everything below, a third layer on top
  await procLanes.first().locator('.lane-name').click()
  const next = editor.locator('.comp-passes[data-next-step="true"]')
  await expect(next).toHaveAttribute('data-scope', 'below')
  await next.locator('.pass-tile[data-pass="cleanup"]').click()
  await next.locator('.verbs button[title^="Run the pass"]').click()
  await expect.poll(belowDone, { timeout: 90_000 }).toBe(3)
  await expect(procLanes).toHaveCount(3, { timeout: 15_000 })
  await expect(procLanes.first().locator('.lane-name')).toContainText('(Clean up #2 down)')
  await settled()
  for (let n = 3; n > 0; n--) {                                                                                // each step removed, the layers below as they were
    await procLanes.first().locator('.lane-name').click()
    await editor.locator('.verbs button[title^="Remove the processing layer"]').click()
    await expect(procLanes).toHaveCount(n - 1, { timeout: 15_000 })
    await settled()
  }
  // AE5: the render settings and output modules in the Output section — half the size, a ProRes 4444 beside the master
  await propsTab(page, 'output')                                                             // K9d (D217): the final's Output is Properties'
  await page.screenshot({ path: 'node_modules/.e2e/k9d-post-output.png' })
  const out = page.locator('#anim-sec-output [data-render-settings]')
  await out.getByLabel('render resolution').selectOption('half')
  await out.getByRole('checkbox', { name: 'ProRes 4444 beside it' }).click()
  await expect.poll(async () => (await api<{ render: { resolution: string; prores: boolean } }>('GET', `/finals/${fin.id}`)).render, { timeout: 10_000 }).toMatchObject({ resolution: 'half', prores: true })
  await expect(out.getByLabel('render depth').locator('option')).toHaveText(['8 bits', '16 bits', '32 bits (float)'])   // K1d: RenderSettings' declared choices
  await out.screenshot({ path: 'node_modules/.e2e/k1d-render.png' })
  await page.locator('.s-foot button.primary', { hasText: /^Render the finished shot/ }).click()          // D121: the Final level's foot
  await expect.poll(async () => (await api<Comp>('GET', `/finals/${fin.id}/composition`)).clip_id, { timeout: 60_000 }).toBeTruthy()
  type RenderJob = { kind: string; status: string; recipe: { final_id: string; settings: { resolution: string; prores: boolean } }; result: { prores?: string } }
  const rj = (await api<{ items: RenderJob[] }>('GET', '/jobs')).items.find((j) => j.kind === 'comp_render' && j.recipe.final_id === fin.id && j.status === 'done')!
  expect(rj.recipe.settings).toMatchObject({ resolution: 'half', prores: true })
  expect(rj.result.prores).toMatch(/master_4444\.mov$/)
  const finished = await api<Done>('GET', `/finals/${fin.id}`)
  expect(finished.clip_id).toBe((await api<Comp>('GET', `/finals/${fin.id}/composition`)).clip_id)                // the finished shot is the final's clip
  await expect(page.locator('#anim-sec-output [data-render-state]')).toHaveText(/rendered at revision \d+/, { timeout: 15_000 })   // the revision the render saw (the edits above moved it)
  // PO1b (D204): the layers made again in place from Clay — nothing moved in the scene, so the plate and Mara keep what they were made with;
  // assembled again, Post brings the new build in, the composition's edits kept — the same final all along
  const before = (await api<Comp>('GET', `/finals/${fin.id}/composition`)).revision
  await page.locator('[data-testid="post-header"] [data-testid="clay-shot-modes"] button[data-mode="draft"]').click()
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')         // D263: Clay's way back is Draft
  await finalRows(page)
  await page.locator('.final-section summary button', { hasText: 'Make the layers again…' }).click()
  await dialog.locator('button.primary', { hasText: 'Make them again in place' }).click()
  await expect.poll(async () => (await api<{ draft_rev: number }>('GET', `/finals/${fin.id}`)).draft_rev, { timeout: 60_000 }).toBe(1)
  const rebuilt = await api<{ assembled_at: string | null; layers: { id: string; kind: string; status: string }[] }>('GET', `/finals/${fin.id}`)
  expect(rebuilt.assembled_at).toBeNull()
  expect(rebuilt.layers.filter((l) => l.kind === 'figure' || l.kind === 'plate').map((l) => l.status)).not.toContain('passes')   // kept as made
  expect((await api<{ items: { id: string; shot_id: string | null }[] }>('GET', '/finals')).items.filter((x) => x.shot_id === linked.id)).toHaveLength(1)
  await page.locator('.final-section .final-foot button', { hasText: /^Assemble (the shot|again)$/ }).click()   // an assembled final's is *Assemble again*
  await expect.poll(async () => (await api<{ assembled_at: string | null }>('GET', `/finals/${fin.id}`)).assembled_at, { timeout: 60_000 }).toBeTruthy()
  await page.locator('.final-section [data-open-final]').click()
  await expect(page.locator('[data-testid="post-draft"]')).toHaveAttribute('data-newer', 'true', { timeout: 15_000 })
  await page.locator('[data-testid="post-draft"] button[data-redraft]').click()
  await expect.poll(async () => (await api<Comp>('GET', `/finals/${fin.id}/composition`)).revision, { timeout: 15_000 }).toBeGreaterThan(before)
  await expect(page.locator('[data-testid="post-draft"]')).not.toHaveAttribute('data-newer', 'true')
  expect((await api<{ stale: boolean }>('GET', `/finals/${fin.id}/composition`)).stale).toBe(false)
})

test('a world\'s look (SY0, B2a): the Look adds a style written in its Inspector; Make a sample image gives it its face; Sketches\' Style picker appends the fragment, which the job records', async ({ page }) => {
  const tag = Date.now().toString(36)
  const sname = `Ink wash ${tag}`
  await openShell(page, 'world/look')
  await page.locator('[data-testid="world-look"] button', { hasText: 'Add style' }).click()                 // the column's verb (D32)
  await expect(page.locator('.style-grid .style-tile.active')).toBeVisible()                                // a tile, selected; written in the Inspector
  const insp = page.locator('[data-testid="world-look-inspector"]')
  await insp.locator('input[aria-label="selected style name"]').fill(sname)
  await insp.locator('textarea[aria-label="selected style fragment"]').fill('ink and wash storyboard, loose brush')
  await expect(page.locator('.style-grid .style-tile.active .name')).toHaveText(sname)
  type WorldLite = { revision: number; styles: { id: string; name: string; fragment: string; group_id: string | null }[] }
  await expect.poll(async () => (await api<WorldLite>('GET', '/story/world')).styles.find((x) => x.name === sname)?.fragment, { timeout: 10_000 }).toBe('ink and wash storyboard, loose brush')
  // D90 (02 §4.1): Make a sample image — one job on the swatch model into the style's own group, whose cover becomes the style's face
  await expect(insp.locator('[data-testid="sample-run-form"] .run-row[data-field="seed"] input')).toHaveValue('90')   // RS9 (A5): its run form, the first sample at 90
  await insp.locator('[data-testid="sample-run-form"]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'node_modules/.e2e/rs9-sample-form.png' })
  await insp.locator('button', { hasText: 'Make a sample image' }).click()
  await expect(page.locator('.style-grid .style-tile.active .face img')).toBeVisible({ timeout: 45_000 })
  const style = (await api<WorldLite>('GET', '/story/world')).styles.find((x) => x.name === sname)!
  const sample = Object.values((await api<{ assets: Record<string, { params: { style_id?: string | null } }> }>('GET', `/groups/${style.group_id}`)).assets)
  expect(sample.length === 1 && sample[0].params.style_id === style.id).toBe(true)                             // the sample ran under the style, on its group
  // Sketches: the picker lists it and says what it appends; the job records the style and the text that ran
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await col.locator('#gen-sec-model').scrollIntoViewIfNeeded()
  await col.locator('.model-card').filter({ has: page.locator('span', { hasText: /^Klein 4B$/ }) }).click()
  await col.locator('#gen-sec-prompt').scrollIntoViewIfNeeded()
  await col.locator('#gen-sec-prompt .segmented button', { hasText: /^Text$/ }).click()
  const pick = col.locator(`.style-pick button[aria-label="${sname}"]`)
  await pick.scrollIntoViewIfNeeded()
  await pick.click()                                                                                      // D90: styles are picked by their sample tile
  await expect(pick).toHaveAttribute('aria-pressed', 'true')
  await expect(pick).toHaveAttribute('title', /ink and wash storyboard, loose brush/)
  await col.locator('.text-prompt textarea').fill('a courier on a rooftop at dawn')
  const before = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  await col.locator('button', { hasText: /^Make \d+ sketch/ }).click()
  type JobLite = { id: string; status: string; origin: { surface?: string } | null; result: { asset_ids?: string[] } | null }
  const jobOf = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => !before.has(j.id) && j.origin?.surface === 'sketch')
  await expect.poll(async () => (await jobOf())?.status, { timeout: 45_000 }).toBe('done')
  type Made = AssetLite & { prompt_text: string | null; params: { style_id?: string | null; style_text?: string | null } }
  const made = await api<Made>('GET', `/assets/${(await jobOf())!.result!.asset_ids![0]}`)
  expect(made.params.style_id).toBe(style.id)
  expect(made.params.style_text).toBe('ink and wash storyboard, loose brush')
  expect(made.prompt_text).toContain('a courier on a rooftop at dawn. ink and wash storyboard, loose brush')
})

test('a character from a picture (SY1, B2a): "Make a character…" on a Bin picture opens it in World with the picture as its hero; a candidate made a reference; Mark final makes the album refuse; @name resolves to the version', async ({ page }) => {
  test.setTimeout(90_000)
  const name = `Mara ${Date.now().toString(36)}`                                       // unique: the project is reused between runs
  const src = await freePicture()
  const [heroId, candId] = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src, src] })).ids
  await api('POST', '/groups/move', { items: [heroId, candId].map((id) => ({ kind: 'asset', id })), to: null })   // both on no page: Imports
  await openShell(page, 'bin')
  await openHome(page, 'imports')                                                                                // on no page: Imports shows them (B4: a stray until the next open)
  await page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${heroId}"]`).click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Make an entity from it' }).hover()
  await page.locator('.ctx-menu .ctx-menu button.item', { hasText: 'Make a character…' }).click()
  const dialog = page.locator('.modal.ask')
  await expect(dialog).toContainText(/Make a character/)
  await dialog.locator('input').fill(name)
  await dialog.locator('button.primary').click()
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^World/)
  await expect(page.locator('[data-testid="world-header"]')).toContainText(name)
  type Version = { id: string; state: string; group_id: string; hero_asset_id: string | null }
  type ProfileLite = { id: string; name: string; versions: Version[] }
  const profile = (await api<{ items: ProfileLite[] }>('GET', '/story/profiles')).items.find((p) => p.name === name)!
  expect(profile.versions[0].hero_asset_id).toBe(heroId)
  const gid = profile.versions[0].group_id
  expect((await api<{ group: { cover_id: string | null } }>('GET', `/groups/${gid}`)).group.cover_id).toBe(heroId)   // the hero on the reference page as its cover
  await expect(page.locator(`[data-testid="world-bin"] .w-tile[data-id="${heroId}"] .w-badge`)).toHaveText('★')
  // a candidate in its bin, made a reference by its right-click
  await api('POST', `/story/profiles/${profile.id}/versions/v1/add`, { asset_ids: [candId], role: 'candidate' })
  const cand = page.locator(`[data-testid="world-bin"] .w-tile[data-id="${candId}"]`)
  await expect(cand).toBeVisible({ timeout: 10_000 })
  await contextChoose(page, cand, 'Use as a reference')
  await expect.poll(async () => (await api<{ group: { items: { id: string }[] } }>('GET', `/groups/${gid}`)).group.items.map((i) => i.id), { timeout: 10_000 }).toContain(candId)
  await expect(page.locator('[data-testid="world-readiness"]')).toContainText('✓ hero')
  // Mark final from the version menu: the album refuses a move on the reference page
  await page.locator('[data-testid="world-header"] button', { hasText: /^v1/ }).click()
  await page.locator('.ctx-menu button.item', { hasText: /^Mark final/ }).click()
  if (await dialog.count()) await dialog.locator('button.primary').click()
  await expect.poll(async () => (await api<{ items: ProfileLite[] }>('GET', '/story/profiles')).items.find((p) => p.id === profile.id)?.versions[0].state, { timeout: 10_000 }).toBe('final')
  await expect(api('POST', '/groups/move', { items: [{ kind: 'asset', id: candId }], to: null })).rejects.toThrow(/423/)
  // the mention: the preview resolves @name to v1's reference set with the hero first
  type Preview = { mentions: { profile_id: string | null; version: string | null; group_id: string }[]; ref_list: { asset_id: string | null }[] }
  const klein4bId = Object.entries((await api<{ models: Record<string, { label: string }> }>('GET', '/capabilities')).models).find(([, m]) => m.label === 'Klein 4B')![0]
  const pv = await api<Preview>('POST', '/recipes/preview', { recipe: { kind: 't2i', model_id: klein4bId, prompt_mode: 'text', prompt_text: `@${name} at the gate`, mentions: [{ profile_id: profile.id, name }] } })
  expect(`${pv.mentions[0]?.profile_id}/${pv.mentions[0]?.version}/${pv.mentions[0]?.group_id}/${pv.ref_list[0]?.asset_id}`).toBe(`${profile.id}/v1/${gid}/${heroId}`)
  await api('POST', '/assets/duplicate', { ids: [src] })                          // the scenarios after take "the newest image": one on no page, not locked in Mara's final set
})

test("a shot's still (SY2, B2a → RS3): Clay's camera has no New shot from this camera (a shot is its scene); the stage's still made in Sketches from a stage lands as the frame of the shot open in Shots", async ({ page }) => {
  test.setTimeout(120_000)
  const name = `Gate ${Date.now().toString(36)}`
  const made = await clayShot(page, `Gatehouse ${name.slice(-5)}`)
  const dialog = page.locator('.modal.ask')
  await libAdd(page, 'blocks', 'block')                                                   // RS8: the preset room retired
  await addCharacter(page)                                                                       // D183: a character's figure
  await section(page, 'camera')
  await expect(page.locator('#anim-sec-camera button[aria-label^="New shot from this camera"]')).toHaveCount(0)   // RS3 (D197 Q2): gone
  void dialog; void name
  type Version = { id: string; stage_id: string | null; camera_id: string | null; frame_asset_id: string | null; takes: { kind: string; id: string }[] }
  type Shot = { id: string; name: string; versions: Version[] }
  // the stage's still (Sketches, From a stage): the passes, then Render frame (the fake engine answers) → the shot's frame, by its camera
  await fromStageIn(page)
  await page.locator('.shot-tab button', { hasText: /^Render passes$/ }).click()
  await page.locator('.shot-tab .shot-prompt').fill('a gatehouse at dawn')
  const go = page.locator('.shot-tab .still-foot button.primary', { hasText: /^Render frame/ })
  await expect(go).toBeEnabled({ timeout: 30_000 })
  await go.click()
  const open = async () => api<Shot>('GET', `/story/shots/${made.shot}`)
  await expect.poll(async () => (await open()).versions[0].frame_asset_id, { timeout: 60_000 }).toBeTruthy()   // made for the shot open in Shots (its For)
  expect((await open()).versions[0].takes.map((t) => t.kind)).toEqual(['image'])
})

test('a flow (17 / SY3, D85; U2 G5: a Shot with lines): the Strip adds Start, Shot and Choice nodes, handle drags connect them, the Inspector edits the line and the options and spawns a shot, Validate lists the advisory problem, and Play walks both branches without queuing a job (Shots, B2a)', async ({ page }) => {
  test.setTimeout(120_000)
  await openShell(page, 'shots/flow')
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
  type FlowLite = { graph: { edges: { from: string; port: string; to: string }[]; start: string | null }; nodes: { id: string; type: string; shot_id: string | null }[] }
  for (const n of (await api<FlowLite>('GET', '/story/flow')).nodes) await api('DELETE', `/story/flow/nodes/${n.id}?shot=delete`)   // a clean slate (the project is reused between runs; RC2a: a kept shot would stay as a node)
  type Hook = { loadFlow: () => Promise<void> }
  await page.evaluate(() => (window as unknown as { __loom2Story: Hook }).__loom2Story.loadFlow())
  await expect(page.locator('.flow-node')).toHaveCount(0)
  // the level's Add ▾ on its bar (D32; K6c: the episode's bar is every level's): three nodes, laid out in a row
  const add = async (what: string) => { await page.locator('[data-testid="shots-flow-strip"] button[aria-label="Add"]').click(); await page.locator('.ctx-menu button', { hasText: `Add ${what}` }).first().click() }
  await add('Start')
  await expect(page.locator('.flow-node.t-start')).toHaveCount(1)
  await add('Shot')                                                                                                       // U2 (G5): a Dialogue is a Shot with lines
  await add('Choice')
  await expect(page.locator('.flow-node')).toHaveCount(3)
  const start = page.locator('.flow-node.t-start'), choice = page.locator('.flow-node.t-choice')
  let dlg = page.locator('.flow-node.t-shot')
  // the nodes landed stepped at the view's centre (they overlap on a small window): lay them out through the index, then one mouse drag
  type Graph = { graph: { revision: number; nodes: { id: string; x: number; y: number }[]; edges: unknown[]; start: string | null } }
  const g0 = (await api<Graph>('GET', '/story/flow')).graph
  const ids = { start: (await start.getAttribute('data-id'))!, dlg: (await dlg.getAttribute('data-id'))!, choice: (await choice.getAttribute('data-id'))! }
  dlg = page.locator(`.flow-node[data-id="${ids.dlg}"]`)                                         // the speaking Shot by its id: a shot made below is a Shot node too
  await api('PUT', '/story/flow/graph', { revision: g0.revision, nodes: [{ id: ids.start, x: 0, y: 0 }, { id: ids.dlg, x: 340, y: 0 }, { id: ids.choice, x: 680, y: 0 }], edges: g0.edges, start: g0.start })
  await page.evaluate(() => (window as unknown as { __loom2Story: Hook }).__loom2Story.loadFlow())
  await page.locator('[data-testid="shots-flow-strip"] button[aria-label="Fit the graph"]').click()
  await expect.poll(async () => (await api<Graph>('GET', '/story/flow')).graph.nodes.find((n) => n.id === ids.choice)?.x).toBe(680)
  const before = await centre(choice.locator('.head'))
  await page.mouse.move(before.x, before.y); await page.mouse.down(); await page.mouse.move(before.x + 10, before.y + 6, { steps: 3 }); await page.mouse.move(before.x + 10, before.y + 90, { steps: 10 }); await page.mouse.up()   // a drag saves on drop
  await expect.poll(async () => (await api<Graph>('GET', '/story/flow')).graph.nodes.find((n) => n.id === ids.choice)?.y ?? 0, { timeout: 10_000 }).toBeGreaterThan(40)
  // the Inspector: the Shot's title and line, the Choice's two options (each an out-port)
  await dlg.locator('.head').click()
  await page.locator('.s-insp input[aria-label="node title"]').fill('Hello')
  await page.locator('.s-insp button', { hasText: '+ line' }).click()
  await page.locator('.s-insp input[aria-label="line 1"]').fill('Hi there.')
  await expect(dlg.locator('.line')).toContainText('Hi there.')
  await choice.locator('.head').click()
  await page.locator('.s-insp button', { hasText: '+ option' }).click()
  await page.locator('.s-insp input[aria-label="option 1"]').fill('Go')
  await page.locator('.s-insp button', { hasText: '+ option' }).click()
  await page.locator('.s-insp input[aria-label="option 2"]').fill('Stay')
  await expect(choice.locator('.react-flow__handle.source')).toHaveCount(2)
  // connect by dragging handles: Start → Hello → Pick, Go → Hello (a loop); Stay leads nowhere (the end)
  const edges = async () => (await api<FlowLite>('GET', '/story/flow')).graph.edges.length
  const drag = async (from: ReturnType<typeof page.locator>, to: ReturnType<typeof page.locator>) => {
    const a = await centre(from), b = await centre(to)
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 24, a.y + 4, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 16 })
    await page.mouse.move(b.x + 1, b.y + 1); await page.mouse.move(b.x, b.y)                        // a pointermove over the handle before the drop: React Flow snaps on it
    await page.mouse.up()
  }
  // one edge at a time: a slow runner (CI) can drop a drag whose pointer events outran React Flow — the second try is the same mouse path
  const connect = async (from: ReturnType<typeof page.locator>, to: ReturnType<typeof page.locator>, want: number) => {
    await drag(from, to)
    if (await expect.poll(edges, { timeout: 4_000 }).toBe(want).then(() => true, () => false)) return
    await drag(from, to)
    await expect.poll(edges, { timeout: 10_000 }).toBe(want)
  }
  await connect(start.locator('.react-flow__handle.source'), dlg.locator('.react-flow__handle.target'), 1)
  await connect(dlg.locator('.react-flow__handle.source'), choice.locator('.react-flow__handle.target'), 2)
  await connect(choice.locator('.react-flow__handle.source').first(), dlg.locator('.react-flow__handle.target'), 3)
  const f = await api<FlowLite>('GET', '/story/flow')
  expect(f.graph.start).toBe(f.nodes.find((n) => n.type === 'start')!.id)
  expect(f.graph.edges.map((e) => (e.port.startsWith('opt:') ? 'opt' : e.port)).sort()).toEqual(['opt', 'out', 'out'])
  // D125 (#4): the Shot was made with its own shot (loom R146), which took the title "Hello" with it; the panel shows the node, then the
  // shot; no "New shot for this node…" any more. Validate: the shot is not final yet — one advisory problem
  await dlg.locator('.head').click()
  await expect(page.locator('.s-insp [data-testid="node-shot-panel"] .shot-head')).toHaveText('Shot · Hello')
  await expect(page.locator('.s-insp button[aria-label^="Make its shot"]')).toHaveCount(0)
  await expect.poll(async () => (await api<{ items: { name: string; owner_node: string | null }[] }>('GET', '/story/shots')).items.find((s) => s.name === 'Hello')?.owner_node).toBeTruthy()
  await page.locator('[data-testid="shots-flow-strip"] button[aria-label="Validate"]').click()
  await expect(page.locator('[data-testid="shots-flow-strip"] .hint')).toContainText(/1 problem/)
  expect((await api<{ problems: { code: string }[] }>('POST', '/story/flow/validate')).problems.map((p) => p.code)).toEqual(['shot_open'])
  // play: the line shows, Next → the two options, Go loops to Hello, Stay ends; no job was queued (loom R143)
  await page.locator('[data-testid="shots-flow-strip"] button[aria-label="Play"]').click()
  const play = page.locator('[data-testid="play-view"]')
  await expect(play.locator('.play-lines')).toContainText('Hi there.')
  await play.locator('button.next').click()
  await expect(play.locator('button.option')).toHaveCount(2)
  await play.locator('button.option', { hasText: 'Go' }).click()
  await expect(play.locator('.play-lines')).toContainText('Hi there.')
  await play.locator('button.next').click()
  await play.locator('button.option', { hasText: 'Stay' }).click()
  await expect(play.locator('.play-card')).toContainText('The end')
  expect(await jobsNaming(...(await api<FlowLite>('GET', '/story/flow')).nodes.flatMap((n) => [n.id, n.shot_id]))).toBe(0)   // playing makes nothing
  await page.locator('[data-testid="shots-flow-strip"] button[aria-label="Stop playing"]').click()
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
  // the files are the truth: after a reload the nodes, the edges and the bound shot come back
  await page.reload()
  await expect(page.locator('.flow-node')).toHaveCount(3)
  await expect(dlg.locator('.shot img, .shot span')).toHaveCount(1)
  expect((await api<FlowLite>('GET', '/story/flow')).nodes.find((n) => n.id === ids.dlg)!.shot_id).toBeTruthy()
  // RC2a (proto01_animate 31 §3b): one record — a shot made elsewhere is a Shot node outside the routes; the speaking Shot takes it from its panel,
  // the bare node goes (the speaking Shot's own shot was empty: it is dropped), and the shot's name is the node's title
  const made = await api<{ id: string; owner_node: string }>('POST', '/story/shots', { name: 'From the camera' })
  await expect(page.locator('.flow-node')).toHaveCount(4)
  await dlg.locator('.head').click()
  await page.locator('.s-insp select[aria-label="bind shot"]').selectOption({ label: 'From the camera' })
  await expect(page.locator('.flow-node')).toHaveCount(3)
  await expect(page.locator('.s-insp [data-testid="node-shot-panel"] .shot-head')).toHaveText('Shot · Hello')
  expect((await api<FlowLite>('GET', '/story/flow')).nodes.find((n) => n.id === ids.dlg)!.shot_id).toBe(made.id)
  // RC2c: a scene of the speaking Shot from its right-click, its frame on the canvas; New Shot from this Shot puts a sibling in it
  const dlgNode = dlg
  await dlgNode.locator('.head').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Make a sequence of it…$/ }).click()
  await page.locator('.modal.ask input').fill('At the gate')
  await page.locator('.modal.ask button.primary').click()
  await expect(page.locator('.scene-frame[data-scene="At the gate"]')).toBeVisible()
  await dlgNode.locator('.head').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^New Shot from this Shot$/ }).click()
  await expect(page.locator('.flow-node', { hasText: 'Hello · 2' })).toHaveCount(1)
  type ScenesLite = { items: { name: string; node_ids: string[] }[] }
  await expect.poll(async () => (await api<ScenesLite>('GET', '/story/scenes')).items.find((s) => s.name === 'At the gate')?.node_ids.length).toBe(2)
  // RC2e: Save as a template… keeps it in World › Presets; the Flow's right-click places one from it
  await dlgNode.locator('.head').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Save as a template…$/ }).click()
  await page.locator('.modal.ask input').fill('Gate talk')
  await page.locator('.modal.ask button.primary').click()
  await expect.poll(async () => (await api<{ items: { name: string }[] }>('GET', '/story/shot-templates')).items.map((t) => t.name)).toContain('Gate talk')
  const pane = page.locator('.react-flow__pane')
  await pane.click({ button: 'right', position: { x: 30, y: 30 } })
  await page.locator('.ctx-menu .item.sub', { hasText: /^New Shot from a template/ }).hover()
  await page.locator('.ctx-menu button.item', { hasText: /^Gate talk$/ }).click()
  await expect(page.locator('.flow-node', { hasText: 'Gate talk' })).toHaveCount(1)
  // RC2d: the Shots list orders by scene (the scene's name heads its rows) and finds a shot by a word
  await page.locator('[data-testid="shots-flow-strip"] button', { hasText: 'List' }).click()                                              // D157 Q11: the Flow's List view
  await page.locator('select[aria-label="shot order"]').selectOption('scene')
  await expect(page.locator('.shots-board tr.grp', { hasText: 'At the gate' })).toHaveCount(1)
  await page.locator('input[aria-label="search shots"]').fill('Hello · 2')
  await expect(page.locator('.shots-board tr.row')).toHaveCount(1)
  for (const t of (await api<{ items: { id: string; name: string }[] }>('GET', '/story/shot-templates')).items) if (t.name === 'Gate talk') await api('DELETE', `/story/shot-templates/${t.id}`)
})

test("a plate projected and filled (D135 · PF1): a moving camera's final shot makes its plate projected and filled — Stage places keyframes along the path, the server fills what none saw (an Edit document's Fill on the fake engine), the frames are made from them; the plate row's chip and its heal tick (Shots, B2a)", async ({ page }) => {
  test.setTimeout(150_000)
  await clayShot(page, 'Filled plate')
  const dialog = page.locator('.modal.ask')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Hook = { setRange: (a: number, b: number) => void; setFrame: (f: number) => void; keyCamera: () => void; updateCamera: (id: string, p: object) => void
    state: () => { current: { cameras: { id: string; pos: number[] }[] } } }
  await page.evaluate(() => {                                                                              // the camera swings 3 m sideways over half a second
    const h = (window as unknown as { __loom2Stage: Hook }).__loom2Stage
    h.setRange(0, 12); h.setFrame(0); h.keyCamera()
    const cam = h.state().current.cameras[0]
    h.setFrame(12); h.updateCamera(cam.id, { pos: [cam.pos[0] + 3, cam.pos[1], cam.pos[2] - 1] }); h.keyCamera()
  })
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await expect(dialog.locator('[data-choice="plate"] button.active')).toHaveText(/^projected and filled · chosen: the camera turns \d+°$/)   // D135: the camera's travel advises it — RS6e: the choice preset
  await page.screenshot({ path: 'node_modules/.e2e/pf1-make-confirm.png' })
  await dialog.locator('button.primary').click()
  await finalRows(page)
  await expect(page.locator('.final-section .final-row')).toBeVisible({ timeout: 60_000 })
  const stage = (await api<{ items: { id: string; name: string }[] }>('GET', '/stages')).items.find((s) => s.name === 'Filled plate')!
  const fin = (await api<{ items: { id: string; layers: { id: string; method: string }[] }[] }>('GET', `/finals?stage_id=${stage.id}`)).items[0]
  expect(fin.layers.find((l) => l.id === 'plate')!.method).toBe('filled')
  await page.locator('.final-section li[data-kind="plate"] button', { hasText: 'Make the plate' }).click()
  type Key = { frame: number; asset_id: string | null; job_id: string | null }
  type Plate = { status: string; frames_done: number; keys: Key[]; heal: boolean }
  const plateOf = async () => (await api<{ layers: (Plate & { id: string })[] }>('GET', `/finals/${fin.id}`)).layers.find((l) => l.id === 'plate')!
  await expect.poll(async () => { const p = await plateOf(); return `${p.status} ${p.frames_done}` }, { timeout: 120_000 }).toBe('done 9')
  const plate = await plateOf()
  expect(plate.keys.length).toBeGreaterThan(0); expect(plate.keys.at(-1)!.frame).toBe(8)                    // the last frame is a keyframe
  expect(plate.keys.every((k) => !!k.asset_id)).toBe(true)
  expect(plate.keys.some((k) => !!k.job_id)).toBe(true)                                                      // at least one keyframe was filled
  const pf = await fetch(`http://127.0.0.1:${env().port}/finals/${fin.id}/layers/plate/frames/8`, { headers: { 'X-Loom-Token': env().token } })
  expect(pf.status).toBe(200)
  const chip = page.locator('.final-section li[data-kind="plate"] .plate-method')
  await expect(chip).toHaveText(/^filled ▾/)
  await expect(page.locator('.final-section li[data-kind="plate"] .status')).toHaveText(/done · 9 frames/)
  await chip.click()                                                                                         // Q29: the heal, a tick on the plate's row
  await page.locator('.ctx-menu button.item', { hasText: /^Heal the frames between$/ }).click()
  await expect.poll(async () => (await plateOf()).heal).toBe(true)
  await expect(chip).toHaveText(/^filled · heal ▾/)
  await chip.click()
  await expect(page.locator('.ctx-menu button.item', { hasText: /Project and fill again$/ })).toBeVisible()        // ticked: the method it is
  await page.screenshot({ path: 'node_modules/.e2e/pf1-plate-menu.png' })
  await page.mouse.click(1100, 700)
  // RS6h (A29 · B25): the plate's settings — the Fill's own sentence shown, its growth set and kept on the plate for the next Fill
  await page.locator('.final-section li[data-kind="plate"] [data-plate-settings]').click()
  const prf = page.locator('.final-section [data-testid="plate-run-form"]')
  await expect(prf.locator('[data-field="fill_lead"] input')).toHaveAttribute('placeholder', /Continue the surrounding surfaces/)
  await prf.locator('[data-field="fill_expand"] input').fill('64'); await prf.locator('[data-field="fill_expand"] input').press('Enter')
  await expect.poll(async () => ((await plateOf()) as unknown as { plate_run: { fill_expand: number } | null }).plate_run?.fill_expand ?? null, { timeout: 10_000 }).toBe(64)
  // D238: the plate's calculation — the projected plate's values kept on the plate
  const plateRack = page.locator('.final-section [data-testid="plate-rack"]')
  await plateRack.locator('[data-testid="plate-rack-toggle"]').click()
  await expect(plateRack.locator('.rack-group h5')).toHaveText(['the anchors', 'the projected plate'])
  await expect(plateRack.locator('[data-field="key_bad"] input')).toHaveValue('0.08')
  await plateRack.locator('[data-field="key_bad"] input').fill('0.12'); await plateRack.locator('[data-field="key_bad"] input').press('Enter')
  await expect.poll(async () => ((await plateOf()) as unknown as { plate_run: { key_bad: number } | null }).plate_run?.key_bad ?? null, { timeout: 10_000 }).toBe(0.12)
  await page.screenshot({ path: 'node_modules/.e2e/d238-plate-rack.png' })
})

test("an episode (17 / SY4, D85): the Shots bin lists a final shot and adds it stamped; the checklist names the plain clip; Export asks, writes the FCPXML with a chapter marker and markers.txt, and the SRT carries the node's line; the old deep link redirects (Shots and Episode, B2a)", async ({ page }) => {
  test.setTimeout(120_000)
  // a final shot: a clip at the project format (the fake engine), a Dialogue node bound to it
  const fmt = (await api<{ format: { width: number; height: number } }>('GET', '/project')).format
  const img = (await sketchPics(1))[0].id
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  type JobLite = { id: string; status: string; result: { clip_id?: string } }
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: img, width: fmt.width, height: fmt.height, frames: 9, fps: 16, prompt_text: 'episode clip' }, stage: false, origin: { suite: 'animate', surface: 'clip' } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  const clipId = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.clip_id!
  const name = `Ep ${Date.now().toString(36)}`
  const shot = await api<{ id: string }>('POST', '/story/shots', { name, clip_id: clipId })
  await api('POST', `/story/shots/${shot.id}/versions/v1/finalize`)
  const node = await api<{ id: string; revision: number }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `${name} node`, x: 900, y: 500 })
  await api('PATCH', `/story/flow/nodes/${node.id}`, { revision: node.revision, lines: [{ speaker: null, text: 'Open the gate.' }] })
  await api('POST', `/story/flow/nodes/${node.id}/bind`, { shot_id: shot.id })
  // RC2b (D96): the node's Shot card carries its length — 9 frames at 16 fps from its clip
  await openShell(page, 'shots/flow')
  await expect(page.locator(`.flow-node[data-id="${node.id}"] [data-length]`)).toHaveText('0.6 s')
  await openShell(page, 'episode')
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^Episode/)
  await page.locator('.seq-list-head button[title^="New cut"]').click()
  const dialog = page.locator('.modal.ask')
  await dialog.locator('input').fill(name)
  await dialog.locator('button.primary').click()
  await expect(page.locator('.seq-row.active')).toContainText(name)
  const card = page.locator(`.shots-bin .seq-clip-card[data-shot="${shot.id}"]`)
  await expect(card).toHaveClass(/\bfinal\b/)
  await expect(card).toContainText(`${name} node`)
  await card.locator('button[aria-label^="add shot"]').click()                                // + : stamped with the shot, its version and its node
  await expect(page.locator('.cut-clip.k-take')).toHaveCount(1)
  await page.locator('.seq-bin:not(.shots-bin) .seq-clip-card button').first().click()         // a plain clip beside it
  await expect(page.locator('.cut-clip.k-take')).toHaveCount(2)
  type TL = { id: string; name: string; clips: { clip_id: string; shot_id: string | null; shot_version: string | null; node_id: string | null }[] }
  await expect.poll(async () => (await api<{ items: TL[] }>('GET', '/timelines')).items.find((t) => t.name === name)?.clips.length, { timeout: 10_000 }).toBe(2)
  const tl = (await api<{ items: TL[] }>('GET', '/timelines')).items.find((t) => t.name === name)!
  expect(tl.clips[0]).toMatchObject({ clip_id: clipId, shot_id: shot.id, shot_version: 'v1', node_id: node.id })
  expect(tl.clips[1].shot_id).toBeNull()
  await expect(page.locator('.seq-insp .seq-check li.warn')).toHaveCount(1)                   // clip 2: a plain clip
  await expect(page.locator('[data-testid="episode-layer"] .s-foot .estimate')).toContainText('1 to check before the export')
  // Export for Resolve ▶ (the panel foot, D125 S14): the checklist asks once, then one folder named after the cut holds the FCPXML with the
  // marker, the EDL, the SRT and markers.txt
  await page.locator('[data-testid="episode-layer"] .s-foot button.primary', { hasText: /^Export for Resolve/ }).click()
  await expect(dialog).toContainText(/1 of 2 clips listed/)
  await dialog.locator('button.primary').click()
  await expect(page.locator('.seq-insp .hint', { hasText: 'last:' })).toContainText(`timelines/${tl.id}/`)
  const fx = await api<{ text: string; path: string }>('POST', `/timelines/${tl.id}/export`, { format: 'fcpxml' })
  expect(fx.text).toContain(`value="${name} node"`)
  expect(fx.text.match(/<(chapter-)?marker /g)).toHaveLength(1)                              // CE2: a FilmCraft cut's FCPXML is FilmCraft's (chapter-marker)
  const srt = await api<{ text: string }>('POST', `/timelines/${tl.id}/export`, { format: 'srt' })
  expect(srt.text).toContain('Open the gate.')
  expect(srt.text).toContain('00:00:00,000 -->')
  // CN2: the line voiced on the fake runner rides the FCPXML's audio lane
  const voice = await api<{ id: string }>('POST', '/story/voices', { name: `Ep voice ${name}`, voice: 'af_heart' })
  const tts = await api<{ job_ids: string[] }>('POST', `/story/flow/nodes/${node.id}/lines/0/voice`, { voice_id: voice.id })
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === tts.job_ids[0])?.status, { timeout: 60_000 }).toBe('done')
  const fx2 = await api<{ text: string; audio: number }>('POST', `/timelines/${tl.id}/export`, { format: 'fcpxml' })
  expect(fx2.audio).toBe(1)
  expect(fx2.text).toContain('lane="-1"')
  expect(fx2.text).toContain('hasAudio="1"')
})

test('a voice (19 / CN2, D87): a draft voice from the Cast Inspector\'s form speaks for the character; the Flow Inspector voices a line on the fake runner — the line gets its ▶, an audio asset with a waveform thumbnail lands, "Voice all lines" takes the fallback voice for the speakerless line (World and Shots, B2a)', async ({ page }) => {
  test.setTimeout(120_000)
  // a character with a hero and a Dialogue node with two lines (through the API; the Cast and Flow scenarios cover those mouse paths)
  const img = await freePicture()
  const name = `Vo ${Date.now().toString(36)}`
  const prof = await api<{ id: string; revision: number }>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: img, appearance: 'a courier' })
  const node = await api<{ id: string; revision: number }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `${name} says`, x: 1200, y: 900 })
  await api('PATCH', `/story/flow/nodes/${node.id}`, { revision: node.revision, lines: [{ speaker: prof.id, text: 'Hi there, come in.' }, { speaker: null, text: 'Thank you.' }] })
  await openShell(page, `world/character/${prof.id}/v1`)
  const voices = page.locator('[data-testid="world-inspector"] .voices')
  await expect(voices.locator('select[aria-label="profile voice"]')).toHaveValue('')
  await page.locator('[data-testid="world-inspector"] button[title^="New voice"]').click()             // the form (D32: a button)
  const form = voices.locator('[aria-label="new voice"]')
  await form.locator('input[aria-label="voice name"]').fill(`Narrator ${name}`)
  await expect(form.locator('select[aria-label="kokoro voice"] option')).not.toHaveCount(0)
  await form.locator('select[aria-label="kokoro voice"]').selectOption('am_adam')
  await form.locator('button[aria-label="create voice"]').click()
  await expect(form).toHaveCount(0)
  await expect(voices.locator('select[aria-label="profile voice"] option:checked')).toContainText(`Narrator ${name} · draft`)   // the character speaks with its first voice
  await expect(voices).toContainText('am_adam')
  // Shots' Flow: the node's Inspector — 🎙 on line 1 → the fake runner speaks it → ▶ and the audio asset
  const shotOf = (await api<{ nodes: { id: string; shot_id: string | null }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === node.id)!.shot_id!
  await openShell(page, `shots/${shotOf}/flow`)                                                         // its shot open: the Flow comes up on it
  await page.locator('.w-rail-btn[data-level="flow"]').click()
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
  await page.waitForFunction(() => !!(window as unknown as { __loom2Story?: unknown }).__loom2Story)                  // the Flow's Inspector loaded Story's parts
  await page.evaluate(async (id) => { const h = (window as unknown as { __loom2Story: { loadFlow: () => Promise<void>; selectNode: (id: string) => void } }).__loom2Story; await h.loadFlow(); h.selectNode(id) }, node.id)   // the node selected (the canvas holds many)
  await expect(page.locator('.s-insp input[aria-label="line 1"]')).toHaveValue('Hi there, come in.')
  await expect(page.locator('.s-insp button[aria-label="play line 1"]')).toHaveCount(0)
  await page.locator('.s-insp button[aria-label="voice line 1"]').click()
  await expect(page.locator('.s-insp button[aria-label="play line 1"]')).toBeVisible({ timeout: 60_000 })
  type Line = { text: string; audio_asset_id: string | null; audio_text: string | null }
  const lines = async () => (await api<{ nodes: { id: string; lines: Line[] }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === node.id)!.lines
  expect((await lines())[0]).toMatchObject({ text: 'Hi there, come in.', audio_text: 'Hi there, come in.' })
  const audioId = (await lines())[0].audio_asset_id!
  const asset = await api<{ kind: string; duration_s: number | null; thumb_status: string; parents: string[] }>('GET', `/assets/${audioId}`)
  expect(asset.kind).toBe('audio')
  expect(asset.duration_s).toBeGreaterThan(0.5)
  expect(asset.thumb_status).toBe('done')
  // line 2 has no speaker: "Voice all lines" is refused until a fallback voice is picked, then both lines are covered (line 1 again by its speaker's voice)
  const sel = page.locator('.s-insp select[aria-label="fallback voice"]')
  await sel.selectOption({ label: `Narrator ${name} · draft` })
  await page.locator('.s-insp button[title^="Voice all lines"]').click()
  await expect(page.locator('.s-insp button[aria-label="play line 2"]')).toBeVisible({ timeout: 60_000 })
  await expect.poll(async () => (await lines())[1].audio_asset_id).toBeTruthy()
  // the Catalogue lists it under Type · Audio with its badge
  const audio = await api<{ items: { id: string }[] }>('GET', '/assets?kind=audio&limit=10')
  expect(audio.items.map((a) => a.id)).toContain(audioId)
})

test("experimental extension and lip-sync (D88 → D263): Draft's Extend this clip continues a clip from its own end; a shot version's Lip-sync ▶ stages a talking take from a voiced line, which lands on the version (Shots, B2a)", async ({ page }) => {
  test.setTimeout(150_000)
  type JobLite = { id: string; status: string; error: string | null; result: { clip_id?: string } | null }
  type ClipLite = { id: string; chained_from: string | null; overlap: number; audio_asset_id: string | null; model_id: string }
  const jobDone = async (id: string) => expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === id)?.status, { timeout: 60_000 }).toBe('done')
  const caps = await api<{ defaults: { i2v: string }; experimental: { extend: { models: Record<string, number>; caveat: string }; lipsync: { available: boolean } } }>('GET', '/capabilities')
  const img = await freePicture()
  // Extend — D263: Draft's *Extend this clip (experimental)* on a clip node (was Process's Inspector fold): an Extend node after it; the
  // continuation records its parent and the model's overlap
  const ext = await clayShot(page, `Extend ${Date.now().toString(36)}`)
  await toLevel(page, 'draft')
  await page.locator('[data-testid="draft-none"] [data-starter="empty"] .d-starter-go').click()
  await expect(page.locator('[data-testid="draft-empty-graph"]')).toBeVisible()
  const gid = (await api<{ versions: { draft_graph_id: string | null }[] }>('GET', `/story/shots/${ext.shot}`)).versions[0].draft_graph_id!
  const g = await api<{ revision: number }>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g.revision, graph: { ...g, nodes: [
    { id: 'still', kind: 'picture_asset', props: { asset_id: img } },
    { id: 'clip', kind: 'picture_to_clip', props: { model_id: caps.defaults.i2v, width: 832, height: 480, frames: 17, fps: 16, prompt_text: 'she walks' }, inputs: { start: { node: 'still', out: 'out' } } },
  ] } })
  const stack = page.locator('[data-testid="draft-stack"]')
  await expect(stack.locator('.d-item')).toHaveCount(2)
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'done', { timeout: 60_000 })
  const clipsBefore = new Set((await api<{ items: ClipLite[] }>('GET', '/clips')).items.map((c) => c.id))
  await contextChoose(page, page.locator('[data-testid="draft-editor"] .d-node[data-id="clip"]'), 'Extend this clip (experimental)')   // the node's right-click in the editor
  await expect(stack.locator('.d-item')).toHaveCount(3)
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect.poll(async () => (await api<{ items: ClipLite[] }>('GET', '/clips')).items.find((c) => !clipsBefore.has(c.id) && !!c.chained_from)?.overlap ?? -1, { timeout: 60_000 })
    .toBe(caps.experimental.extend.models[caps.defaults.i2v])
  // lip-sync: a shot whose version has a frame, bound to a node with a voiced line (the fake runner); the verb stages the job; released, the take lands
  const name = `Lip ${Date.now().toString(36)}`
  const shot = await api<{ id: string }>('POST', '/story/shots', { name, frame_asset_id: img })
  const node = await api<{ id: string; revision: number }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `${name} node`, x: 1400, y: 1100 })
  await api('PATCH', `/story/flow/nodes/${node.id}`, { revision: node.revision, lines: [{ speaker: null, text: 'Hello there, nice to see you.' }] })
  await api('POST', `/story/flow/nodes/${node.id}/bind`, { shot_id: shot.id })
  const voice = await api<{ id: string }>('POST', '/story/voices', { name: `${name} voice`, voice: 'af_heart' })
  const tts = await api<{ job_ids: string[] }>('POST', `/story/flow/nodes/${node.id}/lines/0/voice`, { voice_id: voice.id })
  await jobDone(tts.job_ids[0])
  await openShell(page, `shots/${shot.id}/flow`)                                                         // RS4: Shots is the Flow
  await page.locator('.w-rail-btn[data-level="flow"]').click()                                             // the node's Inspector in Shots' Flow
  await page.waitForFunction(() => !!(window as unknown as { __loom2Story?: unknown }).__loom2Story)
  await page.evaluate(async (id) => { const h = (window as unknown as { __loom2Story: { loadFlow: () => Promise<void>; selectNode: (id: string) => void } }).__loom2Story; await h.loadFlow(); h.selectNode(id) }, node.id)
  const block = page.locator('.s-insp .lipsync')
  await expect(block.locator('.badge.experimental')).toBeVisible()
  await expect(block.locator('select[aria-label="lip-sync line"] option')).toContainText([`${name} node`])
  await block.locator('select[aria-label="lip-sync preset"]').selectOption('fast')
  await page.locator('.s-insp button[aria-label^="Lip-sync"]').click()
  const dialog = page.locator('.modal.ask')
  await expect(dialog).toContainText('experimental')
  await dialog.locator('button.primary').click()
  type Lip = JobLite & { kind: string; recipe: { audio?: { asset_id: string }; preset: string }; origin: { surface: string; ref: string } | null }
  const lipJob = async () => (await api<{ items: Lip[] }>('GET', '/jobs')).items.find((j) => j.origin?.surface === 'lipsync' && j.origin.ref === shot.id)
  await expect.poll(async () => (await lipJob())?.status, { timeout: 15_000 }).toBe('staged')
  expect((await lipJob())!.recipe.preset).toBe('fast')
  await api('POST', `/jobs/${(await lipJob())!.id}/release`)
  await jobDone((await lipJob())!.id)
  const clipId = (await lipJob())!.result!.clip_id!
  const lc = (await api<{ items: ClipLite[] }>('GET', '/clips')).items.find((c) => c.id === clipId)!
  expect(lc.audio_asset_id).toBeTruthy()
  type ShotLite = { versions: { id: string; clip_id: string | null; takes: { kind: string; id: string }[] }[] }
  await expect.poll(async () => (await api<ShotLite>('GET', `/story/shots/${shot.id}`)).versions[0].takes.some((t) => t.kind === 'clip' && t.id === clipId), { timeout: 10_000 }).toBe(true)
})

test('lora slots (18 / LT1, D25): the Model tab lists the loras folder\'s file for Klein 4B, a slot with a strength rides the recipe, the job\'s compiled summary names the loader\'s file and the manifest records the slot (in Sketches, B2a)', async ({ page }) => {
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await col.locator('#gen-sec-model').scrollIntoViewIfNeeded()
  await page.locator('.model-card').filter({ has: page.locator('span', { hasText: /^Klein 4B$/ }) }).click()
  await page.locator('[data-testid="world-sketches"] summary', { hasText: /^LoRAs/ }).click()                                         // D90: the slots fold away until one is used
  const slot = page.locator('[data-testid="world-sketches"] select[aria-label="LoRA slot 1"]')
  await expect(slot.locator('option', { hasText: 'smoke/mara_smoke' })).toHaveCount(1)                   // the e2e tree's file LoRA (e2e_setup.py)
  if (JSON.parse(process.env.LOOM2_E2E ?? '{}').variant === 'open') {                                       // D26: a file declares no licence — listed, disabled, with the sentence
    await expect(slot.locator('option[disabled]', { hasText: 'smoke/mara_smoke' })).toContainText('open variant')
    await expect(slot.locator('option:not([disabled])', { hasText: '· file' })).toHaveCount(0)              // no file is enabled (the project's own trained LoRA may be)
    return
  }
  await slot.selectOption('file:smoke/mara_smoke.safetensors')
  const strength = page.locator('[data-testid="world-sketches"] input[aria-label="LoRA strength 1"]')
  await expect(strength).toBeVisible()
  await strength.fill('0.7')
  await expect(page.locator('[data-testid="world-sketches"] select[aria-label="LoRA slot 2"]')).toBeEnabled()                       // the next slot opens
  await col.locator('#gen-sec-prompt').scrollIntoViewIfNeeded()
  await col.locator('#gen-sec-prompt .segmented button', { hasText: /^Text$/ }).click()
  await page.locator('[data-testid="world-sketches"] textarea').fill('a courier in the trained look')
  const known = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  const go = page.locator('[data-testid="world-sketches"] button', { hasText: /^Make \d+ sketch/ })
  await expect(go).toBeEnabled()
  const count = Number((await go.textContent())!.match(/Make (\d+)/)![1])
  await go.click()
  type Sketch = { id: string; status: string; origin: { surface?: string } | null; result: { asset_ids?: string[] } | null }
  const mine = async () => (await api<{ items: Sketch[] }>('GET', '/jobs')).items.filter((j) => !known.has(j.id) && j.origin?.surface === 'sketch')
  await expect.poll(async () => (await mine()).filter((j) => j.status === 'done').length, { timeout: 45_000 }).toBe(count)   // the sketches land in Sketches
  type Made = AssetLite & { params: { recipe: { loras: { model_id: string; strength: number }[] } } }
  const newest = await api<Made>('GET', `/assets/${(await mine())[0].result!.asset_ids![0]}`)
  expect(newest.params.recipe.loras).toEqual([{ model_id: 'file:smoke/mara_smoke.safetensors', strength: 0.7 }])
  type JobLite = { id: string; status: string; result: { compiled?: { loras?: { model_id: string; strength: number; lora_name: string | null }[] } } | null }
  const jobOf = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === newest.job_id)!
  await expect.poll(async () => (await jobOf()).status, { timeout: 15_000 }).toBe('done')         // the asset lands a moment before its job is marked done
  const job = await jobOf()
  expect(job.result?.compiled?.loras?.[0]).toEqual({ model_id: 'file:smoke/mara_smoke.safetensors', strength: 0.7, lora_name: 'smoke/mara_smoke.safetensors' })
  // the slot is cleared by its own select; a model the file does not fit never lists it under the open variant (the backend's 422 covers the rest)
  await col.locator('#gen-sec-model').scrollIntoViewIfNeeded()
  await page.locator('[data-testid="world-sketches"] select[aria-label="LoRA slot 1"]').selectOption('')
  await expect(page.locator('[data-testid="world-sketches"] input[aria-label="LoRA strength 1"]')).toHaveCount(0)
})

test('a subject is a Cast character (D92 · UI7): the subject card picks a profile by its hero, shows its sheet (D93 B4: no copy), and the job carries its references through the profile mention (in Sketches, B2a)', async ({ page }) => {
  test.setTimeout(90_000)
  const name = `Ines ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const hero = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]            // a copy: no other scenario's image moves
  type ProfileLite = { id: string; name: string; current: string; versions: { id: string; group_id: string }[] }
  const prof = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: hero, appearance: `${name}, a lighthouse keeper in a yellow oilskin` })
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await col.locator('#gen-sec-model').scrollIntoViewIfNeeded()
  await col.locator('.model-card').filter({ has: page.locator('span', { hasText: /^Klein 4B$/ }) }).click()   // takes references
  await col.locator('#gen-sec-prompt').scrollIntoViewIfNeeded()
  await col.locator('#gen-sec-prompt .segmented button', { hasText: /^Tree$/ }).click()
  type GenHook = { getState: () => { panel: { tree: Record<string, unknown> }; set: (p: Record<string, unknown>) => void } }
  await page.evaluate(() => { const g = (window as unknown as { __loom2Generate: GenHook }).__loom2Generate.getState(); g.set({ tree: { ...g.panel.tree, subjects: [] }, mentions: [] }) })   // World seeds Make with the entity open: start from none
  await page.locator('.gen-tree .full button', { hasText: 'subject' }).click()
  const card = page.locator('.gen-tree .subject').last()
  const pick = card.locator(`[aria-label^="subject"][aria-label$="from World"] button[aria-label="${name}"]`)
  await expect(pick.locator('img')).toBeVisible()                                         // the profile by its hero image
  await pick.click()
  await expect(card.locator('.subject-sheet')).toContainText(`${name}, a lighthouse keeper in a yellow oilskin`)   // D93 (B4): the sheet, read from Cast
  await expect(card.locator('textarea')).toHaveCount(0)                                   // … not copied into a description to edit
  await expect(card.locator('.linked-to')).toContainText(name)
  await expect(page.locator('.mention-chips .mchip', { hasText: name })).toBeVisible()  // the profile mention, recorded by the link
  await expect(page.locator('.ref-from-mentions .ref-slot').first()).toBeVisible({ timeout: 20_000 })
  const go = col.locator('button', { hasText: /^Make \d+ sketch/ })
  await expect(go).toBeEnabled({ timeout: 30_000 })
  await go.click()
  type JobLite = { status: string; recipe: { refs?: { asset_id: string; mention?: string | null }[]; mentions?: { profile_id?: string | null; subject?: number | null; group_id: string; asset_ids: string[] }[] } }
  const mine = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.recipe.mentions?.some((m) => m.profile_id === prof.id))
  await expect.poll(async () => (await mine())?.status, { timeout: 45_000 }).toBe('done')
  const job = (await mine())!
  const m = job.recipe.mentions!.find((x) => x.profile_id === prof.id)!
  expect(m.subject).toBe(0)
  expect(m.group_id).toBe(prof.versions[0].group_id)
  expect(m.asset_ids).toContain(hero)
  expect(job.recipe.refs?.some((r) => r.asset_id === hero && r.mention === m.group_id)).toBe(true)   // the hero rides as a reference
  await card.locator('button[aria-label="unlink subject 1"]').click()
  await expect(page.locator('.mention-chips .mchip', { hasText: name })).toHaveCount(0)
})

test('Add to World ▸ (D93 · A2, B2a): a character without a look takes a Bin picture as its hero from the picture\'s right-click; World shows it', async ({ page }) => {
  const name = `Noor ${Date.now().toString(36)}`
  type Version = { id: string; group_id: string; hero_asset_id: string | null; appearance: string }
  type ProfileLite = { id: string; versions: Version[] }
  const prof = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character' })              // no hero, no references
  expect(prof.versions[0].appearance).toBe('')                                                            // A9: the sheet starts empty
  const img = await freePicture()
  const pic = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [img] })).ids[0]        // a copy, on no page: Imports
  await api('POST', '/groups/move', { items: [{ kind: 'asset', id: pic }], to: null })
  await openShell(page, 'bin')
  await openHome(page, 'imports')                                                                                // on no page: Imports shows them (B4: a stray until the next open)
  const tile = page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${pic}"]`)
  await tile.click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Add to World' }).hover()
  await page.locator('.ctx-menu .ctx-menu > .item.sub', { hasText: `${name} · v1` }).first().hover()
  await page.locator('.ctx-menu .ctx-menu .ctx-menu button.item', { hasText: 'as the hero' }).click()
  await expect(page.locator('.toast', { hasText: `is ${name}'s hero` })).toBeVisible()
  await expect.poll(async () => (await api<ProfileLite>('GET', `/story/profiles/${prof.id}`)).versions[0].hero_asset_id).toBe(pic)
  const ref = (await api<{ group: { cover_id: string | null; items: { id: string }[] } }>('GET', `/groups/${prof.versions[0].group_id}`)).group
  expect(ref.cover_id).toBe(pic)                                                                           // onto the reference set, as its cover
  await expect(tile).toHaveCount(0)                                                                         // it left Imports
  await openShell(page, `world/character/${prof.id}/v1`)
  await expect(page.locator(`[data-testid="world-bin"] .w-tile[data-id="${pic}"] .w-badge`)).toHaveText('★')
})

test('a live character sheet (D93 · B4, B5): an outfit edited in Cast shows on the linked subject and rides the job; the version chip switches the job to that version\'s references (the Sheet and Sketches, B2a)', async ({ page }) => {
  test.setTimeout(120_000)
  const name = `Ida ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const sent = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]            // a copy: no other scenario's image moves
  type Version = { id: string; label: string; group_id: string; hero_asset_id: string | null; outfit: string; colours: { hex: string; object: string }[] }
  type ProfileLite = { id: string; name: string; current: string; revision: number; versions: Version[] }
  const p1 = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: sent, appearance: `${name}, a tall woman with silver hair`, outfit: 'a grey wool coat', label: 'rain gear' })
  const hero = p1.versions[0].hero_asset_id!                                                                // K36: a hero with a home elsewhere is copied into the character's — v1's own is the copy (the flake of 2026-11-06…13: the test held the id it sent)
  const p2 = await api<ProfileLite>('POST', `/story/profiles/${p1.id}/versions`)                              // v2: a copy (its references duplicated), current
  await api('PATCH', `/story/profiles/${p1.id}`, { revision: p2.revision, versions: [{ id: 'v2', label: 'winter' }] })
  const [v1, v2] = p2.versions
  // Cast: v2's outfit and a bound colour, typed on the version page (saved after a pause)
  await openMake(page, 'character', p1.id, 'v2')                                                         // D161: the sheet's words are Make's
  await expect(page.locator('[data-testid="world-header"]')).toContainText('v2 · winter')
  await page.locator('#cast-outfit').fill('a yellow oilskin')
  await page.locator('.cast-sheet button', { hasText: 'colour' }).click()
  await page.locator('.cast-sheet input[aria-label="colour 1"]').fill('#c0392b')                       // M1: a new row has no colour until one is picked
  await page.locator('.cast-sheet input[aria-label="colour 1: what it colours"]').fill('oilskin')
  await expect(page.locator('.cast-sheet .sheet-sent')).toContainText('wearing a yellow oilskin, #C0392B oilskin')
  await expect.poll(async () => { const v = (await api<ProfileLite>('GET', `/story/profiles/${p1.id}`)).versions[1]; return `${v.outfit}|${v.colours.map((c) => `${c.hex} ${c.object}`).join()}` }).toBe('a yellow oilskin|#C0392B oilskin')
  await page.screenshot({ path: 'node_modules/.e2e/d93b-smoke-cast.png' })
  // Generate: the subject linked to the character shows the edited sheet, the chip says the version
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await col.locator('#gen-sec-model').scrollIntoViewIfNeeded()
  await col.locator('.model-card').filter({ has: page.locator('span', { hasText: /^Klein 4B$/ }) }).click()   // takes references
  await col.locator('#gen-sec-prompt').scrollIntoViewIfNeeded()
  await col.locator('#gen-sec-prompt .segmented button', { hasText: /^Tree$/ }).click()
  type GenHook = { getState: () => { panel: { tree: Record<string, unknown> }; set: (p: Record<string, unknown>) => void } }
  await page.evaluate(() => { const g = (window as unknown as { __loom2Generate: GenHook }).__loom2Generate.getState(); g.set({ tree: { ...g.panel.tree, subjects: [] }, mentions: [] }) })   // World seeds Make with the entity open: start from none
  await page.locator('.gen-tree .full button', { hasText: 'subject' }).click()
  const card = page.locator('.gen-tree .subject').last()
  await card.locator(`[aria-label^="subject"][aria-label$="from World"] button[aria-label="${name}"]`).click()
  await expect(card.locator('.subject-sheet')).toContainText('a yellow oilskin')
  await expect(card.locator('.version-chip')).toHaveText(/v2 · winter/)
  await col.locator('#gen-sec-preview summary').click()
  await expect(page.locator('.preview-composed')).toContainText(`${name}, a tall woman with silver hair, wearing a yellow oilskin, #C0392B oilskin`)   // T8: as sent
  await expect(page.locator('.preview-box')).toContainText('wearing a yellow oilskin, #C0392B oilskin')
  const go = col.locator('button', { hasText: /^Make \d+ sketch/ })
  type JobLite = { id: string; status: string; recipe: { prompt_json?: { subjects?: { description?: string }[] }; refs?: { asset_id: string; mention?: string | null }[]; mentions?: { profile_id?: string | null; version?: string | null; group_id: string; asset_ids: string[]; composed?: string | null }[] } }
  const jobsFor = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.filter((j) => j.recipe.mentions?.some((m) => m.profile_id === p1.id))
  await expect(go).toBeEnabled({ timeout: 30_000 })
  await go.click()
  await expect.poll(async () => { const js = await jobsFor(); return js.length > 0 && js.every((j) => j.status === 'done') }, { timeout: 60_000 }).toBe(true)
  const first = (await jobsFor())[0]
  const m1 = first.recipe.mentions!.find((m) => m.profile_id === p1.id)!
  expect(first.recipe.prompt_json?.subjects?.[0].description).toContain('wearing a yellow oilskin, #C0392B oilskin')   // the job's prompt carries the sheet's edit
  expect(m1.version).toBe('v2')
  expect(m1.group_id).toBe(v2.group_id)
  expect(m1.composed).toBe(first.recipe.prompt_json?.subjects?.[0].description)
  // the version chip: v1 (rain gear) — its sheet on the card, and the next job takes v1's references
  await card.locator('.version-chip').click()
  await page.locator('.ctx-menu button.item', { hasText: 'v1 · rain gear' }).click()
  await expect(card.locator('.version-chip')).toHaveText(/v1 · rain gear/)
  await expect(card.locator('.subject-sheet')).toContainText('a grey wool coat')
  await expect(page.locator('.preview-composed')).toContainText('wearing a grey wool coat', { timeout: 20_000 })
  await page.screenshot({ path: 'node_modules/.e2e/d93b-smoke-generate.png' })
  const before = new Set((await jobsFor()).map((j) => j.id))
  await expect(go).toBeEnabled({ timeout: 30_000 })
  await go.click()
  await expect.poll(async () => { const js = (await jobsFor()).filter((j) => !before.has(j.id)); return js.length > 0 && js.every((j) => j.status === 'done') }, { timeout: 60_000 }).toBe(true)
  const second = (await jobsFor()).find((j) => !before.has(j.id))!
  const m2 = second.recipe.mentions!.find((m) => m.profile_id === p1.id)!
  expect(m2.version).toBe('v1')
  expect(m2.group_id).toBe(v1.group_id)
  expect(m2.asset_ids).toContain(hero)                                                                      // v1's own hero, not v2's copy
  expect(second.recipe.refs?.filter((r) => r.mention === v1.group_id).map((r) => r.asset_id)).toContain(hero)
  expect(second.recipe.refs?.some((r) => r.mention === v2.group_id)).toBe(false)
  expect(second.recipe.prompt_json?.subjects?.[0].description).toContain('wearing a grey wool coat')
})

test('a shot\'s place (D93 · C6, B2a): the Flow Inspector sets where a shot with lines happens, from World\'s places; the node\'s card says it', async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const src = { id: await freePicture() }
  const copies = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id, src.id, src.id] })).ids   // copies: no other scenario's image moves
  type ProfileLite = { id: string; name: string; versions: { id: string; group_id: string }[] }
  const mk = (name: string, cls: string, hero: string, appearance: string) => api<ProfileLite>('POST', '/story/profiles', { name, cls, hero_asset_id: hero, appearance })
  const mara = await mk(`Mara ${tag}`, 'character', copies[0], `Mara ${tag}, a wiry courier`)
  const joe = await mk(`Joe ${tag}`, 'character', copies[1], 'a tall fisherman with a grey beard')
  const quay = await mk(`Quay ${tag}`, 'place', copies[2], 'a stone quay at dusk, fishing boats')
  const node = await api<{ id: string }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `At the gate ${tag}`, x: 2400, y: 1600 })
  await api('POST', `/story/flow/nodes/${node.id}/shot`, { name: `Gate ${tag}` })
  type NodeLite = { id: string; revision: number; place_id: string | null }
  const nodeOf = async () => (await api<{ nodes: NodeLite[] }>('GET', '/story/flow')).nodes.find((n) => n.id === node.id)!
  await api('PATCH', `/story/flow/nodes/${node.id}`, { revision: (await nodeOf()).revision, lines: [{ speaker: mara.id, text: '"We go at dawn."' }, { speaker: joe.id, text: 'Not without the key.' }, { speaker: mara.id, text: 'Then find it.' }] })
  // Shots' Flow: the node's Inspector — where (a place of World)
  await openShell(page, 'shots/flow')
  type Hook = { loadFlow: () => Promise<void>; selectNode: (id: string | null) => void }
  await page.waitForFunction(() => !!(window as unknown as { __loom2Story?: unknown }).__loom2Story)
  await page.evaluate(async (id) => { const h = (window as unknown as { __loom2Story: Hook }).__loom2Story; await h.loadFlow(); h.selectNode(id) }, node.id)
  await page.locator('.s-insp select[aria-label="where (a World place)"]').selectOption(quay.id)
  await expect.poll(async () => (await nodeOf()).place_id).toBe(quay.id)
  await expect(page.locator(`.flow-node[data-id="${node.id}"] .place`)).toHaveText(`@ ${quay.name}`)
})

test('figures bound to characters (D93 · C8): a figure picks a character in the Inspector or by right-click, the Outliner says who, the Render tab\'s deck shows each figure\'s slot, and the frame\'s job carries their references and sheets left to right (Shots, B2a)', async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const src = { id: await freePicture() }
  const copies = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id, src.id] })).ids
  type ProfileLite = { id: string; name: string; versions: { id: string; group_id: string }[] }
  const ana = await api<ProfileLite>('POST', '/story/profiles', { name: `Ana ${tag}`, cls: 'character', hero_asset_id: copies[0], appearance: 'a short woman in a red raincoat' })
  const bo = await api<ProfileLite>('POST', '/story/profiles', { name: `Bo ${tag}`, cls: 'character', hero_asset_id: copies[1], appearance: 'a lanky boy with a green cap' })
  type StageLite = { id: string; revision: number; objects: { id: string; name: string; profile_id: string | null }[] }
  const st0 = await api<StageLite>('POST', '/stages', { name: `Figures ${tag}` })
  const figure = (id: string, name: string, x: number) => ({ id, kind: 'mannequin', name, preset: 'adult', transform: { pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {} }, colour_id: 1 })
  await api('PUT', `/stages/${st0.id}`, { ...st0, objects: [figure('fig_r', 'Right one', 1.2), figure('fig_l', 'Left one', -1.2)],
    cameras: [{ id: 'cam_1', name: 'Camera 1', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }], active_camera: 'cam_1' })
  await clayOn(page, st0.id, `Figures ${tag}`)
  type StageHook = { open: (id: string) => Promise<void> }
  await expect.poll(async () => page.evaluate(() => !!(window as unknown as { __loom2Stage?: StageHook }).__loom2Stage), { timeout: 30_000 }).toBe(true)
  await page.evaluate(async (id) => { await (window as unknown as { __loom2Stage: StageHook }).__loom2Stage.open(id) }, st0.id)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await section(page, 'scene')
  // the left figure: the Inspector's tiles (the Cast's characters by their heroes)
  await page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: 'Left one' }) }).click()
  const tile = page.locator(`.w-insp [aria-label="the figure's character"] button[aria-label="${ana.name}"]`)   // D95 (AN1): the Selection section
  await expect(tile.locator('img')).toBeVisible()
  await tile.click()
  await expect(page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: 'Left one' }) }).locator('.bound-tag')).toContainText(ana.name)
  // the right figure: right-click ▸ Bind to a character ▸ Bo
  await page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: 'Right one' }) }).click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Bind to a character' }).hover()
  await page.locator('.ctx-menu button.item', { hasText: bo.name }).click()
  await expect(page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: 'Right one' }) }).locator('.bound-tag')).toContainText(bo.name)
  await expect.poll(async () => (await api<StageLite>('GET', `/stages/${st0.id}`)).objects.map((o) => [o.id, o.profile_id]), { timeout: 10_000 }).toEqual([['fig_r', bo.id], ['fig_l', ana.id]])
  // the frame form (D121: Image › From a stage): the deck's figure slots (image 2 the left figure's, image 3 the right's) and the lines
  await fromStageIn(page)
  await expect(page.locator('.shot-tab .figure-slot')).toHaveCount(2, { timeout: 20_000 })
  await expect(page.locator('.shot-tab .figure-slot').nth(0).locator('.fig-badge')).toHaveText(`fig 1 · ${ana.name}`)
  await expect(page.locator('.shot-tab .figure-lines')).toContainText(`figure 1 · ${ana.name} → image 2`)
  await expect(page.locator('.shot-tab .prompt-preview')).toContainText(`figure 1 is ${ana.name} (reference image 2), a short woman in a red raincoat; figure 2 is ${bo.name} (reference image 3)`)
  await page.locator('.shot-tab button', { hasText: /^Render passes$/ }).click()
  const go = page.locator('.shot-tab .still-foot button.primary', { hasText: /^Render frame/ })
  await expect(go).toBeEnabled({ timeout: 30_000 })
  await go.click()
  type JobLite = { status: string; result: { serialized_prompt?: string } | null; recipe: { kind: string; stage_id?: string; refs?: { asset_id: string; mention?: string | null }[]; mentions?: { figure?: string | null; profile_id?: string | null; asset_ids: string[] }[] } }
  const mine = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.filter((j) => j.recipe.kind === 'stage_shot' && j.recipe.stage_id === st0.id)
  await expect.poll(async () => { const js = await mine(); return js.length > 0 && js.every((j) => j.status === 'done') }, { timeout: 60_000 }).toBe(true)
  const job = (await mine())[0]
  expect(job.recipe.mentions?.map((m) => [m.figure, m.profile_id])).toEqual([['fig_l', ana.id], ['fig_r', bo.id]])   // left to right, not the document's order
  const heroes = await Promise.all([ana, bo].map(async (x) => (await api<{ versions: { hero_asset_id: string | null }[] }>('GET', `/story/profiles/${x.id}`)).versions[0].hero_asset_id))
  expect(job.recipe.refs?.map((r) => r.asset_id)).toEqual(heroes)                                           // K36: each hero its own copy (the duplicates had a home)
  expect(job.result?.serialized_prompt).toContain(`From left to right in image 1: figure 1 is ${ana.name} (reference image 2), a short woman in a red raincoat; figure 2 is ${bo.name} (reference image 3), a lanky boy with a green cap.`)
})

test('Flatten image (D90 · UI6): the canvas menu\'s Layer ▸ folds a group, a blend mode and an adjustment into one layer, exactly as the server flattens; Undo brings the layers back; Save (D95: the document and a Catalogue version) still matches (World’s Edit, B2a)', async ({ page }) => {
  type Ed = { getState: () => { doc: { id: string; layers: { id: string; name: string; kind: string }[] } | null; addLayer: (k: string, extra?: Record<string, unknown>) => unknown; updateNode: (id: string, p: Record<string, unknown>) => void; groupNodes: (ids: string[]) => void; duplicateNodes: (ids: string[]) => void; undo: () => void; save: () => Promise<boolean>; docDirty: boolean } }
  const ed = () => page.evaluate(() => { const s = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState(); return { layers: s.doc!.layers.map((n) => ({ id: n.id, name: n.name, kind: n.kind })), dirty: s.docDirty } })
  const raw = async (docId: string): Promise<Buffer> => {
    const e = env()
    const r = await fetch(`http://127.0.0.1:${e.port}/documents/${docId}/export`, { method: 'POST', headers: { 'X-Loom-Token': e.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ format: 'raw' }) })
    expect(r.status).toBe(200)
    return Buffer.from(await r.arrayBuffer())
  }
  await openShell(page, 'bin', { renderer: 'webgl' })
  await openHome(page, 'world/sketches', 'pictures')
  const photo = (await sketchPics(8)).at(-1)!.id   // a plain photo (a saved document has layers)
  await contextChoose(page, page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${photo}"]`), 'Open in Edit')
  const docId = await page.waitForFunction(() => (window as unknown as { __loom2Editor?: Ed }).__loom2Editor?.getState().doc?.id ?? null).then((h) => h.jsonValue() as Promise<string>)
  // arrange (dev hook): a copy of the photo in a group at screen, an invert adjustment on top at 40 %
  await page.evaluate(() => {
    const s = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState()
    s.duplicateNodes([s.doc!.layers[0].id])
    const wash = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().doc!.layers[0]
    s.updateNode(wash.id, { blend: 'screen', opacity: 0.6 })
    s.groupNodes([wash.id])
    s.addLayer('adjustment', { type: 'invert', params: {}, opacity: 0.4 })
  })
  expect((await ed()).layers.map((n) => n.kind)).toEqual(['adjustment', 'group', 'raster'])
  const bottom = (await ed()).layers[2].name
  await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().save())
  const before = await raw(docId)
  // the action: right-click the canvas → Layer ▸ → Flatten image
  const canvas = page.locator('.edit-canvas canvas')
  await canvas.click({ button: 'right', position: { x: 40, y: 40 } })
  await page.locator('.ctx-menu .item.sub', { hasText: /^Layer/ }).hover()
  const flat = page.locator('.ctx-menu .ctx-menu button.item', { hasText: 'Flatten image' })
  await expect(flat).toBeEnabled()
  await flat.click()
  await expect(page.locator('.toast', { hasText: /^Flattened 4 layers into/ })).toBeVisible()
  await expect.poll(async () => (await ed()).layers.length).toBe(1)
  const after = await ed()
  expect(after.layers[0]).toMatchObject({ kind: 'raster', name: bottom })
  expect(after.dirty).toBe(true)
  await expect(page.locator('.layer-row')).toHaveCount(1)
  await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().save())
  expect((await api<{ layers: unknown[] }>('GET', `/documents/${docId}`)).layers).toHaveLength(1)
  expect((await raw(docId)).equals(before)).toBe(true)                                                 // the one layer renders what the stack rendered
  // Save after the flatten (D95: one Save writes the document and a Catalogue version): a new asset from the same pixels
  const last = async () => (await api<{ meta: { last_flatten_asset?: string } }>('GET', `/documents/${docId}`)).meta.last_flatten_asset ?? null
  const a0 = await last()
  await page.locator('.edit-canvas canvas').click({ button: 'right', position: { x: 40, y: 40 } })
  await page.locator('.ctx-menu .item.sub', { hasText: /^Document/ }).hover()
  await page.locator('.ctx-menu .ctx-menu button.item', { has: page.locator('.lbl', { hasText: /^Save$/ }) }).click()
  await expect(page.locator('.toast', { hasText: /^Saved · a new version in the Bin/ })).toBeVisible()
  await expect.poll(last).not.toBe(a0)
  expect((await api<{ params: { layers: number } }>('GET', `/assets/${await last()}`)).params.layers).toBe(1)                // flattened from the one-layer document
  // Undo (the layers footer's More ▾ has it too): the three layers again
  await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().undo())
  expect((await ed()).layers.map((n) => n.kind)).toEqual(['adjustment', 'group', 'raster'])
  await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().save())
  expect((await raw(docId)).equals(before)).toBe(true)
  // the layers footer's More ▾ lists it as well
  // a click (press + release in place) opens it and chooses nothing, although this tall menu is placed over its button (the fix in
  // ContextMenu.tsx: before, the release chose the entry under the pointer — Solo)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await expect(page.locator('.ctx-menu button.item', { hasText: 'Flatten image' })).toBeEnabled()
  expect((await ed()).layers.map((n) => n.kind)).toEqual(['adjustment', 'group', 'raster'])
  expect(await page.evaluate(() => (window as unknown as { __loom2Editor: { getState: () => { history: { label: string }[] } } }).__loom2Editor.getState().history.at(-1)?.label)).not.toMatch(/solo|visib/i)
  await page.keyboard.press('Escape')
})

test('the drawer (D95 · AN1, B2a): the Dock\'s Bin in World\'s Sketches and Clay — a double-click adds a reference in Make and makes a picture the shot\'s still in Clay (D259); a tile dragged onto a reference slot takes it', async ({ page }) => {
  const tag = Date.now().toString(36)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Drawer ${tag}`, scene: 'new' })
  const id = await freePicture(`drawer${tag}`)                                                              // a plain picture of its own (the newest may be another scenario's frame)
  const home = await api<{ id: string }>('POST', '/bin/homes', { path: 'world/sketches' })
  await api('POST', '/groups/move', { items: [{ kind: 'asset', id }], to: home.id })
  await openShell(page, 'world/sketches')
  await page.locator('.dock .dock-tabs button', { hasText: 'Bin' }).click()
  const grid = page.locator('.dock .bin-grid')
  await drawerHome(page, 'world/sketches')
  await page.locator('.dock .bin-bar .segmented button', { hasText: 'pictures' }).click(); await drawerListed(page)
  const tile = grid.locator(`.w-tile[data-id="${id}"]`)
  await expect(tile).toBeVisible()
  await page.locator('[data-testid="world-sketches"] #gen-sec-refs').scrollIntoViewIfNeeded()
  await tile.dblclick()                                                                                      // Make: a reference
  await expect(page.locator(`.ref-slots .ref-slot img[src*="${id}"]`)).toHaveCount(1)                     // in a slot (an earlier scenario may have left one)
  // a tile dragged onto an empty reference slot takes it (frame/drag.ts)
  const second = grid.locator(`.w-tile:not([data-id="${id}"])`).nth(1)
  const id2 = (await second.getAttribute('data-id'))!
  const slot = page.locator('.ref-slots .ref-slot:not(:has(img))').first()
  const from = await centre(second), to = await centre(slot)
  await page.mouse.move(from.x, from.y); await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y - 8, { steps: 3 })
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
  await expect(page.locator(`.ref-slots .ref-slot img[src*="${id2}"]`)).toHaveCount(1)
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')
  await expect(page.locator('.dock .bin')).toBeVisible()                                                    // the drawer stays open across the layers
  const third = page.locator('.dock .bin-grid .w-tile').nth(1)
  const id3 = (await third.getAttribute('data-id'))!
  await third.dblclick()                                                                                   // Clay: the shot's still (D259; was Performance's start frame, D263)
  await expect.poll(async () => (await api<{ versions: { frame_asset_id: string | null }[] }>('GET', `/story/shots/${a.shot_id}`)).versions[0].frame_asset_id, { timeout: 10_000 }).toBe(id3)
  await page.locator('nav.tabs button.tab', { hasText: 'Bin' }).click()
  await expect(page.locator('.dock .dock-tabs button', { hasText: 'Bin' })).toHaveCount(0)                  // the Bin layer is the Bin itself
})

test("the Bin's Trash (B2a): a tile's right-click moves it to the trash, which counts it; there Restore puts it back and Delete permanently… removes it (asked first); the drawer's double-click restores", async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches')
  await page.locator('[data-testid="bin-grid"] .w-chips button', { hasText: 'pictures' }).click()
  await expect(page.locator('[data-testid="bin-count"]')).toBeVisible()
  const id = (await binTiles(page).last().getAttribute('data-id'))!
  const tile = page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${id}"]`)                     // by its id: a landing asset moves the others
  const trashedAt = async () => (await api<{ trashed_at: string | null }>('GET', `/assets/${id}`)).trashed_at
  await contextChoose(page, tile, 'Trash')
  await expect.poll(trashedAt, { timeout: 10_000 }).toBeTruthy()
  await expect(tile).toHaveCount(0)                                                                  // gone from Imports
  const trash = page.locator('[data-testid="bin-tree"] .b-node[data-path="trash"]')
  await expect(trash.locator('.n')).toHaveText(/^[1-9]\d*$/)
  await trash.locator('.b-open').click()
  await expect(trash).toHaveClass(/active/)
  const there = page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${id}"]`)
  await expect(there).toBeVisible()
  await expect(page.locator('[data-testid="bin-grid"] .w-bin-head button', { hasText: /Empty trash/ })).toBeEnabled()
  await page.screenshot({ path: 'node_modules/.e2e/bin-trash.png' })
  await contextChoose(page, there, 'Restore')
  await expect.poll(trashedAt, { timeout: 10_000 }).toBeNull()
  await expect(there).toHaveCount(0)
  // trashed again; the drawer's double-click restores it (D95)
  await api('POST', '/assets/trash', { ids: [id] })
  await page.locator('nav.tabs button.tab', { hasText: 'World' }).click()
  await page.locator('.dock .dock-tabs button', { hasText: 'Bin' }).click()
  await page.locator('[data-testid="bin-drawer-homes"] .b-node[data-path="trash"] .b-open').click()
  await page.locator(`.dock .bin-grid .w-tile[data-id="${id}"]`).dblclick()
  await expect.poll(trashedAt, { timeout: 10_000 }).toBeNull()
  // trashed again, then deleted permanently from its right-click
  await api('POST', '/assets/trash', { ids: [id] })
  await page.locator('nav.tabs button.tab', { hasText: 'Bin' }).click()
  await page.locator('[data-testid="bin-tree"] .b-node[data-path="trash"] .b-open').click()
  await contextChoose(page, there, 'Delete permanently…')
  const dialog = page.locator('.modal.ask')
  await expect(dialog).toContainText('cannot be undone')
  await dialog.locator('button', { hasText: /^Delete permanently$/ }).click()
  await expect.poll(async () => { try { await trashedAt(); return 'there' } catch { return 'gone' } }, { timeout: 10_000 }).toBe('gone')
  await expect(there).toHaveCount(0)
})

test('AN1 step 5 (D95): the Clay level adds an image plane from the Bin, renames it by right-click, shows the passes in Scene; the still is Clay\'s Still section, not Image\'s (Shots, B2a; D186)', async ({ page }) => {
  await clayShot(page, 'Plane test')
  const dialog = page.locator('.modal.ask')
  await section(page, 'scene')
  await propsTab(page, 'render')                                                                                   // K9b (D217): the passes are Properties' Render tab
  await expect(page.locator('[data-testid="render-passes"] [data-passes-state]')).toContainText('No passes yet for')   // #16: the passes at a glance
  await libAction(page, 'pictures', /^Add image plane/)                           // #18: opens the Bin
  const bin = page.locator('.dock .bin')
  await expect(bin).toBeVisible()
  await drawerHome(page, 'world/sketches')
  await bin.locator('.bin-bar .segmented button', { hasText: 'pictures' }).click(); await drawerListed(page)
  await bin.locator('.bin-grid .w-tile').first().dblclick()                                                    // the Clay level's verb: an image plane
  const row = page.locator('.outl-row', { has: page.locator('.kind', { hasText: 'plane' }) })
  await expect(row).toHaveCount(1)
  await row.click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Rename/ }).click()                                // D32: rename has a mouse placement
  await dialog.locator('input').fill('Backdrop')
  await dialog.locator('button.primary').click()
  await expect(row.locator('.name')).toHaveText('Backdrop')
  await fromStageIn(page)                                                                                    // #5 → D186: the stills of the stage, in Clay's Still section
  await expect(page.locator('.shot-tab .head .hint')).toContainText(/mm/)                                  // the active camera
  await expect(page.locator('[data-testid="still-models"] .model-card.active span').first()).toHaveText(/Klein/)   // the measured default first
  await expect(page.locator('[data-testid="still-foot"] button.primary')).toHaveText(/^Render frame/)
  await page.locator('nav.tabs button.tab', { hasText: 'World' }).click()
  await page.locator('.w-rail-btn[aria-label="Sketches"]').click()
  await expect(page.locator('[data-testid="world-sketches"]')).toBeVisible()
  await expect(page.locator('[data-testid="world-sketches"] .gen-source')).toHaveCount(0)                  // World's Make is the prompt's alone
})

test("the 3D view and a prop's height (D142 → D270, CW4): a character's Figure draws it in 3D in the centre, bound, the view's own settings on the left, no Bench tab; a prop's height is read from its name, edited in Cast, and its model stands at it on its bench beside a 1.75 m figure (World’s Sheet, B2a)", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  type V = { id: string; height_m: number | null; model_asset_id: string | null }
  type ProfileLite = { id: string; current: string; versions: V[] }
  type StageLite = { id: string; name: string; purpose: string; bound: { profile_id: string; version: string } | null; objects: { id: string; kind: string; profile_id: string | null; height_m: number | null; body: { height_m: number } | null }[] }
  const mara = await api<ProfileLite>('POST', '/story/profiles', { name: `Mara ${tag}`, cls: 'character', appearance: 'a fisher' })
  await api('PATCH', `/story/profiles/${mara.id}`, { revision: 0, versions: [{ id: 'v1', body: { height_m: 1.62 } }] })
  await openLibrary(page, 'character', mara.id)
  await expect(page.locator('[data-testid="world-clay"] [data-testid="stage-look"] canvas').first()).toBeVisible({ timeout: 20_000 })   // D270: the Figure tab's own 3D view
  await expect(page.locator('[data-testid="world-clay-tabs"] button')).toHaveText(['Figure', 'Skeleton', 'Poses'])                     // no Bench tab
  await expect(page.locator('[data-testid="look-fold"]')).toBeVisible()                                                                // the view's settings, on the left
  await expect(page.locator('[data-testid="world-layer"] .w-left #anim-sec-scene')).toHaveCount(0)                                     // no scene editor here
  const benches = async () => (await api<{ items: StageLite[] }>('GET', '/stages?purpose=bench')).items
  await expect.poll(async () => (await benches()).some((b) => b.bound?.profile_id === mara.id), { timeout: 10_000 }).toBe(true)
  const bench = (await benches()).find((b) => b.bound?.profile_id === mara.id)!
  expect(bench.objects[0].profile_id).toBe(mara.id)
  expect(bench.objects[0].body?.height_m).toBe(1.62)
  expect((await api<{ items: StageLite[] }>('GET', '/stages')).items.map((s) => s.id)).not.toContain(bench.id)          // out of the stage list
  await page.screenshot({ path: 'node_modules/.e2e/cw3-bench.png' })
  await expect(page.locator('[data-testid="world-clay-builder"]')).toBeVisible()
  // CW4: a prop's height — read from its name, edited in Cast; its bench stands the model at it
  const cup = await api<ProfileLite>('POST', '/story/profiles', { name: `Grandma cup ${tag}`, cls: 'prop' })
  expect(cup.versions[0].height_m).toBe(0.1)
  const glb = `${process.cwd().replace(/\\/g, '/')}/../orchestrator/tests/fixtures/motion/test_rig.glb`      // a GLB import (D128): both builds, no job
  await api('POST', `/story/profiles/${cup.id}/versions/v1/model/import`, { path: glb })
  await openLibrary(page, 'prop', cup.id)
  const h = page.locator('.prop-height input')
  await expect(h).toHaveValue('0.1')
  await h.fill('0.12'); await h.press('Enter')
  await expect.poll(async () => (await api<ProfileLite>('GET', `/story/profiles/${cup.id}`)).versions[0].height_m, { timeout: 10_000 }).toBe(0.12)
  await expect(page.locator('[data-testid="world-clay"] [data-testid="stage-look"] canvas').first()).toBeVisible({ timeout: 20_000 })   // D270: the Model tab draws the model
  const pb = (await benches()).find((b) => b.bound?.profile_id === cup.id)!
  expect(pb.objects.map((o) => o.kind)).toEqual(['mesh', 'mannequin'])
  expect(pb.objects[0].height_m).toBe(0.12)
  const drawn = async (id: string) => page.evaluate((x) => (window as unknown as { __loom2Stage: { heightOf: (id: string) => number | null } }).__loom2Stage.heightOf(x), id)
  await expect.poll(async () => drawn(pb.objects[0].id), { timeout: 20_000 }).toBeCloseTo(0.12, 2)          // the model at its height (the GLB arrives)
  await expect.poll(async () => (await drawn(pb.objects[1].id)) ?? 0, { timeout: 10_000 }).toBeGreaterThan(1.6)   // the figure beside it
  await page.screenshot({ path: 'node_modules/.e2e/cw4-prop-bench.png' })
})

test("a place's set (CW6, D143): Build the set ▶ queues MoGe on the set picture and says when the relief fits nothing; a fitted set is drawn over its picture and baked on its own; a wall's foot dragged deepens the room; the kind is one click; a face's material is named; Fill ▶ paints the faces one after another; Bench ▶ opens Clay on the set from the picture's camera (World’s Sheet, B2a)", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  type Face = { id: string; texture_asset_id: string | null; baked_asset_id: string | null; seen: number | null; bad: number | null; filled: boolean; material: string; fill_job_id: string | null }
  type PS = { kind: string; sizes: Record<string, number>; parts: Record<string, boolean>; faces: Face[]; sources: { asset_id: string; camera: { pos: number[]; target: number[] } }[]; baked_key: string | null; keep_fills_key?: string | null }
  type ProfileLite = { id: string; revision: number; versions: { id: string; place_set: PS | null; anim_ref_asset_id: string | null }[] }
  const img = await freePicture()
  const place = await api<ProfileLite>('POST', '/story/profiles', { name: `Farm kitchen ${tag}`, cls: 'place', appearance: 'a farmhouse kitchen, whitewashed walls' })
  await api('PUT', `/story/profiles/${place.id}/versions/v1/anim-ref`, { side: 'front', asset_id: img })                 // the set picture
  const prof = async () => api<ProfileLite>('GET', `/story/profiles/${place.id}`)
  const ps = async () => (await prof()).versions[0].place_set
  await openLibrary(page, 'place', place.id)
  const sec = page.locator('section.place-set')
  await expect(sec.locator('[data-status]')).toHaveText('no set yet')
  // Build the set ▶: MoGe on the set picture; the fake engine's relief is a bare triangle — the fit says so, and nothing is set
  await sec.locator('button', { hasText: /^Build the set/ }).click()
  await expect(sec.locator('[data-status]')).toContainText('not fitted', { timeout: 30_000 })
  const jobs = (await api<{ items: { origin: { surface: string; ref: string; payload: Record<string, unknown> } | null; recipe: { kind: string; asset_id: string } }[] }>('GET', '/jobs')).items
  const fit = jobs.find((j) => j.origin?.surface === 'set_fit' && j.origin.ref === place.id)!
  expect(fit.recipe).toMatchObject({ kind: 'image_to_set', asset_id: img })
  expect(fit.origin!.payload).toMatchObject({ version: 'v1', camera_height_m: 1.6 })
  expect(await ps()).toBeNull()
  // a set as a fit leaves it (a room seen from near its front, the camera at eye level): drawn over the picture, then baked here
  const p0 = await prof()
  await api('PUT', `/story/profiles/${place.id}/versions/v1/set`, { revision: p0.revision, place_set: { kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 }, parts: {}, faces: [], baked_key: null,
    sources: [{ asset_id: img, camera: { pos: [0.3, 1.6, 2], target: [0.1, 1.3, -3], roll: 0, focal_mm: 24, sensor_mm: 36 }, relief_asset_id: null, assumed: ['front', 'height'], lens_deg: 73.7 }] } })
  await expect(sec.locator('.set-overlay polygon.face')).not.toHaveCount(0, { timeout: 10_000 })
  await expect(sec.locator('[data-handle="back"]')).toHaveCount(1)
  await expect(sec.locator('[data-handle="top_back"].assumed')).toHaveCount(1)                                         // the height was guessed: dashed
  await expect.poll(async () => (await ps())?.faces.filter((f) => f.baked_asset_id).length ?? 0, { timeout: 30_000 }).toBe(5)   // the front wall is off
  const baked = (await ps())!
  expect(baked.baked_key).toBeTruthy()
  expect(baked.faces.find((f) => f.id === 'wall_back')!.seen ?? 0).toBeGreaterThan(0.95)                               // the back wall seen whole (the fake's small pictures: coarse, so still to fill)
  await expect(sec.locator('.set-face')).toHaveCount(5)
  // a wall's foot dragged up the picture: the back wall further away, the room deeper
  const foot = sec.locator('[data-handle="back"] .hit')
  await sec.locator('.set-view').scrollIntoViewIfNeeded()
  const box = (await foot.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 30, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await ps())?.sizes.depth ?? 0, { timeout: 10_000 }).toBeGreaterThan(6.5)
  await expect(sec.locator('[data-status]')).toHaveText('changed since the bake')
  await page.screenshot({ path: 'node_modules/.e2e/cw6-set-builder.png' })
  // the kind is one click, and back; Bake again ▶ bakes the set as it is now
  await sec.locator('.set-kind button', { hasText: /^Corridor$/ }).click()
  await expect.poll(async () => (await ps())?.kind, { timeout: 10_000 }).toBe('corridor')
  await sec.locator('.set-kind button', { hasText: /^Room$/ }).click()
  await expect.poll(async () => (await ps())?.kind, { timeout: 10_000 }).toBe('room')
  await sec.locator('button', { hasText: /^Bake again/ }).click()
  await expect.poll(async () => (await ps())?.faces.filter((f) => f.baked_asset_id).length ?? 0, { timeout: 30_000 }).toBe(5)
  await expect(sec.locator('[data-status]')).toContainText('to fill')
  // a face's material, named for its Fill
  const wall = sec.locator('.set-face[data-face="wall_left"] input')
  await wall.fill('pale ochre plaster'); await wall.press('Enter')
  await expect.poll(async () => (await ps())?.faces.find((f) => f.id === 'wall_left')?.material, { timeout: 10_000 }).toBe('pale ochre plaster')
  // Fill ▶: face after face (the fake engine paints them), each its own texture
  const toFill = (await ps())!.faces.filter((f) => (f.bad ?? 0) >= 0.002).length
  expect(toFill).toBeGreaterThan(0)
  await sec.locator('button', { hasText: /^Fill what the picture never saw/ }).click()
  await expect.poll(async () => (await ps())?.faces.filter((f) => f.filled).length ?? 0, { timeout: 90_000 }).toBe(toFill)
  const filled = (await ps())!.faces.filter((f) => f.filled)
  expect(filled.every((f) => f.texture_asset_id !== f.baked_asset_id && !f.fill_job_id)).toBe(true)
  await expect(sec.locator('[data-status]')).toHaveText('baked and filled')
  expect((await ps())!.faces.every((f) => !('crowd' in f) && !('walkers' in f))).toBe(true)                    // D213: no crowd, no walkers on a face
  await expect(sec.locator('.set-face [data-testid^="crowd-"], .set-face [data-testid^="walkers-"]')).toHaveCount(0)
  // D180 (W60): a thing that moves — picked on the set picture (SAM 3: the fake's mask), kept, standing on the floor; its 3D model made
  await sec.locator('button', { hasText: /^Pick a thing that moves/ }).click()
  const tsheet = page.locator('.modal.things-sheet')
  await expect(tsheet).toBeVisible()
  const tcanvas = tsheet.locator('.things-pic canvas')
  await expect.poll(async () => (await tcanvas.boundingBox())?.width ?? 0).toBeGreaterThan(100)
  const tbox = (await tcanvas.boundingBox())!
  await tcanvas.click({ position: { x: tbox.width * 0.5, y: tbox.height * 0.7 } })
  await expect(tsheet.locator('.things-status')).toHaveAttribute('data-state', 'found', { timeout: 30_000 })
  await tsheet.locator(`input[aria-label="the thing's name"]`).fill('Cart')
  await tsheet.getByRole('button', { name: 'Keep as a thing' }).click()
  await expect(tsheet.locator('.things-kept')).toContainText('1 kept')
  await page.keyboard.press('Escape')
  type ThingLite = { name: string; base: number[]; card_asset_id: string; mesh_asset_id: string | null }
  const thingsOf = async () => ((await ps()) as unknown as { things: ThingLite[] }).things
  await expect.poll(async () => (await thingsOf()).map((t) => t.name)).toEqual(['Cart'])
  expect((await thingsOf())[0].base[1]).toBe(0)                                                                 // standing on the set's floor
  const thingRow = sec.locator('[data-testid="place-things"] .place-thing')
  await expect(thingRow).toHaveCount(1)
  await thingRow.locator('button', { hasText: /^Make a 3D model/ }).click()
  await expect.poll(async () => (await thingsOf())[0].mesh_asset_id, { timeout: 120_000 }).toBeTruthy()
  await expect(thingRow).toContainText('3D model ✓')
  // D180: the set picture cleaned under the cart (the fake engine's Fill) is the set's picture from now on; Build bakes the faces from it
  // again by itself, their Fills kept (no Fill again)
  const before = (await ps())!.sources[0].asset_id
  await sec.locator('button', { hasText: /^Clean the set picture under them/ }).click()
  await expect.poll(async () => (await ps())?.sources[0].asset_id, { timeout: 120_000 }).not.toBe(before)
  await expect(thingRow).toContainText('gone from the picture')
  await expect.poll(async () => { const s = await ps(); return !!s && !s.keep_fills_key && !!s.baked_key }, { timeout: 60_000 }).toBe(true)
  const rebaked = (await ps())!.faces.filter((f) => f.filled)
  expect(rebaked).toHaveLength(toFill)
  expect(rebaked.every((f) => f.texture_asset_id !== f.baked_asset_id && !filled.some((x) => x.baked_asset_id === f.baked_asset_id))).toBe(true)   // new bakes, the Fills over them
  await expect(sec.locator('[data-status]')).toHaveText('baked and filled')
  await expect(sec.locator('button', { hasText: /^Clean the set picture under them/ })).toHaveCount(0)                    // nothing left to clean: Clean again in its place
  await expect(sec.locator('button', { hasText: /^Clean the set picture again/ })).toBeEnabled()
  await expect(sec.locator('[data-testid="set-fit-form"] [data-field="relief"] button.active')).toHaveText('cut')                 // RS2b–c: the set's run forms
  await expect(sec.locator('[data-testid="set-paint-form"] [data-field="texel_m"] input')).toHaveValue('0')
  // D235: the set's calculation rack — its groups, a value kept on the version at once, defaults put it back
  const setRack = sec.locator('[data-testid="set-rack"]')
  await setRack.locator('[data-testid="set-rack-toggle"]').click()
  await expect(setRack.locator('.rack-group h5')).toHaveText(['fitting the set', 'sizes not seen', 'the bake', 'what the Fill takes', "the picture's letterbox", 'the things'])
  await expect(setRack.locator('[data-field="street_length_m"] input')).toHaveValue('30')
  await setRack.locator('[data-field="street_length_m"] input').fill('60'); await setRack.locator('[data-field="street_length_m"] input').press('Enter')
  type SR = { versions: { set_run: { street_length_m: number } | null }[] }
  await expect.poll(async () => (await api<SR>('GET', `/story/profiles/${place.id}`)).versions[0].set_run?.street_length_m ?? 0, { timeout: 10_000 }).toBe(60)
  await page.screenshot({ path: 'node_modules/.e2e/d235-set-rack.png' })
  await setRack.locator('[data-testid="set-rack-defaults"]').click()
  await expect.poll(async () => (await api<SR>('GET', `/story/profiles/${place.id}`)).versions[0].set_run?.street_length_m ?? 0, { timeout: 10_000 }).toBe(30)
  await setRack.locator('[data-testid="set-rack-toggle"]').click()
  await sec.locator('[data-testid="set-words"] button.link').click()
  await expect(sec.locator('[data-testid="set-words"] [data-word="clean"] textarea')).toHaveValue(/^Remove \{what\}/)
  await page.screenshot({ path: 'node_modules/.e2e/rs2c-set-forms.png' })
  // D270: the Set tab draws the set in its centre, bound to the place, from the picture's camera (the Bench tab gone)
  await expect(page.locator('[data-testid="world-clay"] [data-testid="stage-look"] canvas').first()).toBeVisible({ timeout: 20_000 })
  type StageLite = { bound: { profile_id: string } | null; objects: { kind: string; preset: string | null; profile_id: string | null; place_set: PS | null }[]; cameras: { pos: number[] }[] }
  const bench = (await api<{ items: StageLite[] }>('GET', '/stages?purpose=bench')).items.find((b) => b.bound?.profile_id === place.id)!
  expect(bench.objects[0]).toMatchObject({ kind: 'set', preset: 'built', profile_id: place.id })
  expect(bench.objects[0].place_set!.faces.filter((f) => f.filled)).toHaveLength(toFill)
  expect(bench.cameras[0].pos).toEqual((await ps())!.sources[0].camera.pos)
  await page.waitForTimeout(1500)                                                                // the faces' textures arrive
  await page.screenshot({ path: 'node_modules/.e2e/cw6-bench.png' })
  // K8c (D215): the set drawn as blocks — a floor slab under the room and a ceiling slab over it: the drawn height is the room's and 0.4 m
  const setId = (bench.objects[0] as unknown as { id: string }).id, height = (await ps())!.sizes.height
  const drawnH = () => page.evaluate((x) => (window as unknown as { __loom2Stage: { heightOf: (id: string) => number | null } }).__loom2Stage.heightOf(x), setId)
  await expect.poll(async () => (await drawnH()) ?? 0, { timeout: 10_000 }).toBeCloseTo(height + 0.4, 2)
})

/** RS6c: a free picture of the test's own (an import, in no shot's home) — "the newest image" of the shared project may be another
 *  scenario's clay pass, homed in its shot. */
/** The jobs that name one of these (a shot, a scene, a character …): a count over the project's whole list also counts what the scenario before
 *  left running (D280 — a draft's clip queued three seconds into the next one). */
async function jobsNaming(...ids: (string | null)[]): Promise<number> {
  return (await api<{ items: unknown[] }>('GET', '/jobs')).items.filter((j) => { const s = JSON.stringify(j); return ids.some((id) => id && s.includes(id)) }).length
}

async function freePicture(tag = 'own'): Promise<string> {
  const png = join(tmpdir(), `loom2-e2e-free-${tag}-${Math.random().toString(36).slice(2, 8)}.png`)
  writeFileSync(png, plainPng(640, 360, Math.floor(Math.random() * 64)))                                    // no two alike
  return (await api<{ items: { id: string }[] }>('POST', '/assets/import', { paths: [png] })).items[0].id
}

/** RS6c (D197 G4): a picture from the shot's clay — a clay pass put on its scene through the passes route (a shot with no scene, made
 *  before RS3: the project's newest image — not checked). */
async function clayStart(shotId: string): Promise<string> {
  const v = (await api<{ versions: { stage_id: string | null; camera_id: string | null }[] }>('GET', `/story/shots/${shotId}`)).versions[0]
  if (!v.stage_id || !v.camera_id) return await freePicture()
  const png = plainPng(320, 180), sha = createHash('sha256').update(png).digest('hex'), e = env()
  const put = await fetch(`http://127.0.0.1:${e.port}/blobs/${sha}`, { method: 'PUT', headers: { 'X-Loom-Token': e.token, 'Content-Type': 'application/octet-stream' }, body: png })
  if (!put.ok) throw new Error(`PUT /blobs → ${put.status}`)
  const st = await api<{ revision: number }>('GET', `/stages/${v.stage_id}`)
  const out = await api<{ passes: { camera_id: string; assets: Record<string, string> }[] }>('POST', `/stages/${v.stage_id}/passes`,
    { camera_id: v.camera_id, revision: st.revision, size: { w: 320, h: 180 }, passes: { clay: sha } })
  return out.passes.filter((x) => x.camera_id === v.camera_id).at(-1)!.assets.clay
}
/** RS5, D280 (F3): a plain picture of the test's own. Never take the newest image of the shared project: it can be any scenario's — a
 *  letterboxed one, which a place rightly refuses. A grey PNG, no bars (zlib and a CRC table: no dependency). */
function plainPng(w: number, h: number, tint = 0, paint: ((x: number, y: number) => number[]) | null = null): Buffer {                       // paint: a pixel's three values, or four (its alpha)
  const deep = paint?.(0, 0).length === 4 ? 4 : 3
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type: string, data: Buffer) => { const t = Buffer.from(type, 'ascii'), len = Buffer.alloc(4), sum = Buffer.alloc(4)
    len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, sum]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = deep === 4 ? 6 : 2                  // 8-bit RGB
  const row = Buffer.alloc(1 + w * deep, 0x80); row[0] = 0
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => { const r = Buffer.from(row); for (let x = 0; x < w; x++) { if (paint) r.set(paint(x, y), 1 + x * deep); else r[1 + x * 3] = 0x60 + ((x + y + tint) % 64) } return r }))
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

test("places in Clay (CW7): Sets' + lists the Cast places that have a set — a click adds it bound, tagged with its place; a free copy stands beside it; the final shot's plate is the built set, rendered with no Klein still; a picture set becomes a Cast place with its set being built (Shots, B2a)", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  type Obj = { id: string; kind: string; preset: string | null; name: string; profile_id: string | null; plate_asset_id: string | null }
  type StageLite = { id: string; name: string; revision: number; objects: Obj[]; cameras: { id: string }[] }
  const png = join(tmpdir(), `loom2-e2e-place-${tag}.png`)
  writeFileSync(png, plainPng(960, 540))
  const img = (await api<{ items: { id: string }[] }>('POST', '/assets/import', { paths: [png] })).items[0].id       // its own picture, no bars
  const place = await api<{ id: string; revision: number }>('POST', '/story/profiles', { name: `Dock house ${tag}`, cls: 'place' })
  const cam = { pos: [0.3, 1.6, 2], target: [0.1, 1.3, -3], roll: 0, focal_mm: 24, sensor_mm: 36 }
  const face = (id: string) => ({ id, texture_asset_id: img, baked_asset_id: img, coverage_asset_id: null, texel_m: 0.01, seen: 1, bad: 0, filled: false, material: '', fill_job_id: null })
  await api('PUT', `/story/profiles/${place.id}/versions/v1/set`, { revision: place.revision, place_set: { kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 }, parts: {}, baked_key: 'k',
    faces: ['floor', 'wall_back', 'wall_left', 'wall_right', 'ceiling'].map(face), sources: [{ asset_id: img, camera: cam, relief_asset_id: null, assumed: [], lens_deg: 73.7 }] } })
  await clayShot(page, `Dock ${tag}`)
  const dialog = page.locator('.modal.ask')
  await section(page, 'scene')
  const doc = async () => (await api<{ items: StageLite[] }>('GET', '/stages')).items.find((s) => s.name === `Dock ${tag}`)!
  // the place's card in Sets' +: its set, bound
  await libAdd(page, 'sets', `Dock house ${tag}`)
  await page.keyboard.press('Escape')                                                              // the + panel stays open for more; it would cover the rows
  await expect.poll(async () => (await doc()).objects.filter((o) => o.kind === 'set').map((o) => `${o.preset} ${o.profile_id}`), { timeout: 10_000 }).toEqual([`built ${place.id}`])
  const bound = (await doc()).objects.find((o) => o.kind === 'set')!
  const row = page.locator(`.outl-row[data-id="${bound.id}"]`)
  await expect(row.locator('.bound-tag')).toContainText(`Dock house ${tag}`)
  await page.waitForTimeout(800)                                                                   // the faces' textures arrive
  await page.screenshot({ path: 'node_modules/.e2e/cw7-clay-set.png' })
  // D186 follow-up: a still of the scene carries the place — its set's picture as image 2, shown in the Still's deck before the author's own
  await fromStageIn(page)
  await expect(page.locator('[data-testid="still-place-slot"] .fig-badge')).toHaveText(`place · Dock house ${tag}`, { timeout: 20_000 })
  await expect(page.locator('.shot-tab .prompt-preview')).toContainText(`Image 2 shows the place — Dock house ${tag}: its walls, floor, light and materials.`)
  await section(page, 'scene')
  // a free copy beside it
  await row.locator('.name').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Make a free copy/ }).click()
  await expect.poll(async () => (await doc()).objects.filter((o) => o.kind === 'set').map((o) => o.profile_id), { timeout: 10_000 }).toEqual([place.id, null])
  // the final shot: the plate is the built set, Stage renders it (no Klein still)
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 3))
  const st0 = await doc()
  const shotJobs = async () => (await api<{ items: { kind: string }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'stage_shot' && JSON.stringify(j).includes(st0.id)).length
  const before = await shotJobs()
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await expect(dialog).toContainText(/the plate from the built set/)
  await dialog.locator('button.primary').click()
  type FinP = { id: string; frames: number; layers: { id: string; method: string; status: string; frames_done: number; still_asset_id: string | null }[] }
  const finOf = async () => (await api<{ items: FinP[] }>('GET', `/finals?stage_id=${st0.id}`)).items[0]
  await expect.poll(async () => { const f = await finOf(); const p = f?.layers.find((x) => x.id === 'plate'); return p ? `${p.method} ${p.status} ${p.frames_done}/${f.frames}` : '' }, { timeout: 60_000 })
    .toBe('set done 3/3')
  expect((await finOf()).layers.find((x) => x.id === 'plate')!.still_asset_id).toBe(img)
  expect(await shotJobs()).toBe(before)
  // a picture set becomes a Cast place: its picture the set picture, its set being built
  const made = await api<{ job_id: string }>('POST', `/stages/${st0.id}/image-set`, { asset_id: img, lens_deg: 70 })
  await expect.poll(async () => (await api<{ items: { id: string; status: string }[] }>('GET', '/jobs')).items.find((j) => j.id === made.job_id)?.status, { timeout: 60_000 }).toBe('done')
  await page.evaluate(async (id) => { await (window as unknown as { __loom2Stage: { open: (id: string) => Promise<void> } }).__loom2Stage.open(id) }, st0.id)
  await toLevel(page, 'clay')
  await section(page, 'scene')
  const pic = (await doc()).objects.find((o) => o.kind === 'set' && o.preset === 'image')!
  await page.locator(`.outl-row[data-id="${pic.id}"] .name`).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Make a place from it/ }).click()
  await dialog.locator('input').fill(`Quay ${tag}`)
  await dialog.locator('button.primary').click()
  type ProfileLite = { id: string; name: string; cls: string; versions: { anim_ref_asset_id: string | null }[] }
  await expect.poll(async () => (await api<{ items: ProfileLite[] }>('GET', '/story/profiles')).items.find((p) => p.name === `Quay ${tag}`)?.versions[0].anim_ref_asset_id ?? null, { timeout: 10_000 })
    .toBe(pic.plate_asset_id)
  const quay = (await api<{ items: ProfileLite[] }>('GET', '/story/profiles')).items.find((p) => p.name === `Quay ${tag}`)!
  expect(quay.cls).toBe('place')
  const fits = async () => (await api<{ items: { origin: { surface: string; ref: string } | null }[] }>('GET', '/jobs')).items.filter((j) => j.origin?.surface === 'set_fit' && j.origin.ref === quay.id).length
  await expect.poll(fits, { timeout: 10_000 }).toBe(1)                                                    // asked for after its picture is kept
})

test("Cast in Clay and the line-up (CW3, CW5): a Cast character's card adds its figure bound; Make a free copy frees one with its body; Line-up ▶ stands the characters side by side and Send to a stage ▸ copies them into a new stage (Shots’ Clay and World, B2a)", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  type StageLite = { id: string; name: string; purpose: string; objects: { id: string; kind: string; name: string; profile_id: string | null; preset: string | null; body: { height_m: number } | null }[] }
  const ines = await api<{ id: string }>('POST', '/story/profiles', { name: `Ines ${tag}`, cls: 'character' })
  await api('PATCH', `/story/profiles/${ines.id}`, { revision: 0, versions: [{ id: 'v1', body: { height_m: 1.58 } }] })
  const shot = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Market ${tag}`, scene: 'new' })
  const st = { id: (await api<{ versions: { stage_id: string }[] }>('GET', `/story/shots/${shot.shot_id}`)).versions[0].stage_id }
  await openShell(page, `shots/${shot.shot_id}/clay`)
  await page.locator('#anim-sec-scene').scrollIntoViewIfNeeded()
  // CW3: Cast's characters are cards in Figures' +: a click adds the character's figure, bound
  await libAdd(page, 'figures', `Ines ${tag}`)
  await page.keyboard.press('Escape')                                                              // the + panel stays open for more; it would cover the rows
  const doc = async () => api<StageLite>('GET', `/stages/${st.id}`)
  await expect.poll(async () => (await doc()).objects.find((o) => o.profile_id === ines.id)?.body?.height_m ?? null, { timeout: 10_000 }).toBe(1.58)
  // Make a free copy (the figure's right-click): free, its body as it is
  await page.locator('.outl-row[data-row="object"] .name', { hasText: `Ines ${tag}` }).first().click({ button: 'right' })   // the row's name (its editor opens under it)
  await page.locator('.ctx-menu button.item', { hasText: 'Make a free copy' }).click()
  await expect.poll(async () => (await doc()).objects.filter((o) => o.kind === 'mannequin').length, { timeout: 10_000 }).toBe(2)
  const free = (await doc()).objects.find((o) => o.kind === 'mannequin' && !o.profile_id)!
  expect(free.body?.height_m).toBe(1.58)
  expect(free.name).toBe(`Ines ${tag} (free)`)
  // CW5: Line-up ▶ in World's Sheet — the class's characters side by side before 0.5 m marks, the one open first; Send to a stage ▸ copies them
  await openLibrary(page, 'character', ines.id)
  await page.locator('.w-rail-btn[data-rail="character"]').click({ button: 'right' })                     // RS1: the class's line-up, on the rail's right-click
  await page.locator('.ctx-menu button.item', { hasText: /^Line-up/ }).click()
  const chip = page.locator('[data-testid="bench-chip"]')
  await expect(chip).toContainText('Line-up ·')
  await expect(page.locator('[data-testid="world-clay"]')).toHaveAttribute('data-lineup', 'true')              // on World's bench (RS1)
  const lineup = (await api<{ items: StageLite[] }>('GET', '/stages?purpose=lineup')).items[0]
  expect(lineup.objects[0].preset ?? lineup.objects[0].kind).toBe('lineup')
  expect(lineup.objects[1].profile_id).toBe(ines.id)                                                       // the one open first
  await page.screenshot({ path: 'node_modules/.e2e/cw5-lineup.png' })
  await chip.locator('button', { hasText: 'Send to a stage' }).click()
  await page.locator('.ctx-menu button.item', { hasText: 'Send to a new stage…' }).click()
  const dialog = page.locator('.modal.ask')
  await dialog.locator('input').fill(`From the line-up ${tag}`)
  await dialog.locator('button.primary').click()
  await expect(chip).toHaveCount(0)                                                                  // the new stage is a stage, not the line-up
  await expect.poll(async () => (await api<{ items: StageLite[] }>('GET', '/stages')).items.find((s) => s.name === `From the line-up ${tag}`)?.objects.map((o) => o.profile_id) ?? [], { timeout: 10_000 }).toContain(ines.id)
})

test('a body on the Cast sheet (CA0, 01 §9): height, build and an attachment saved with the sheet; a stage figure bound to the character takes the body when the stage opens (World’s Sheet, B2a)', async ({ page }) => {
  const name = `Grak ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const hero = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  type Body = { height_m: number; build: string; attachments: { kind: string }[] }
  type ProfileLite = { id: string; versions: { id: string; body: Body | null }[] }
  const p = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: hero, appearance: `${name}, a hulking ogre` })
  expect(p.versions[0].body).toBeNull()
  await openLibrary(page, 'character', p.id)
  await page.locator('.cast-body button', { hasText: 'body' }).click()
  await page.locator('.cast-body input[aria-label="height in metres"]').fill('2.4')
  await page.locator('.cast-body .segmented button', { hasText: 'heavy' }).click()
  await page.locator('.cast-body button', { hasText: 'attachment' }).click()
  await page.locator('.cast-body select[aria-label="attachment 1"]').selectOption('horns')
  await expect(page.locator('svg.body-silhouette')).toHaveAttribute('aria-label', 'silhouette, 2.40 m')
  await expect.poll(async () => { const b = (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0].body; return b ? `${b.height_m}|${b.build}|${b.attachments.map((a) => a.kind).join()}` : null }).toBe('2.4|heavy|horns')
  // a shot's stage with a figure bound to the character, no body yet: opening it in Shots › Clay gives the figure the sheet's body
  const shot = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Cave ${name}`, scene: 'new' })
  const sid = (await api<{ versions: { stage_id: string }[] }>('GET', `/story/shots/${shot.shot_id}`)).versions[0].stage_id
  const st = await api<{ id: string; objects: unknown[] } & Record<string, unknown>>('GET', `/stages/${sid}`)
  const fig = { id: 'obj_grak', kind: 'mannequin', name: 'Grak', preset: 'adult', profile_id: p.id, version: null, body: null }
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [...st.objects, fig] })
  await openShell(page, `shots/${shot.shot_id}/clay`)
  const grak = async () => (await api<{ objects: { id: string; body: Body | null }[] }>('GET', `/stages/${st.id}`)).objects.find((o) => o.id === 'obj_grak')
  await expect.poll(async () => (await grak())?.body?.height_m ?? null, { timeout: 15_000 }).toBe(2.4)
  await page.locator('#anim-sec-scene').scrollIntoViewIfNeeded()
  await page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: /^Grak$/ }) }).click()
  await expect(page.locator('.w-insp .sel-editor')).toContainText('from World — 2.40 m · heavy · horns')   // D119 (SC1) → C1: the figure's editor in the Inspector
  await page.evaluate(async (id) => { await (window as unknown as { __loom2Stage: { open: (id: string) => Promise<void> } }).__loom2Stage.open(id) }, st.id)   // reopened: the body stays
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'node_modules/.e2e/ca0-body-stage.png' })                  // a look for the journal: the ogre beside nothing, 2.4 m
})

test('an animation reference picked by hand (CA0 → D161): Make reference candidates ▶ queues two and fills no slot; the author picks the front and the back from the candidates, a slot\'s ✕ clears it (the picture stays a candidate), Discard trashes one (World\'s Build)', async ({ page }) => {
  test.setTimeout(90_000)
  const name = `Ines ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const hero = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  type ProfileLite = { id: string; versions: { id: string; anim_ref_asset_id: string | null; anim_ref_back_asset_id: string | null }[] }
  const p = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: hero, appearance: `${name}, a dancer in a red dress` })
  await openMake(page, 'character', p.id)                                                               // C0 (Q2): the A-pose slots under Make's sheet
  await expect(page.locator('.anim-ref-slot[data-side="front"]')).toContainText('none yet')
  await expect(page.locator('.anim-ref button', { hasText: /^Make reference candidates/ })).toHaveCount(0)   // RS2 (PG22): no make with settings of its own — Make's framing is the way
  await api('POST', `/story/profiles/${p.id}/versions/v1/anim-ref`, { side: 'front', count: 2 })           // the candidates, as a reference make lands them
  const cands = page.locator('[data-testid="anim-ref-candidates"] .anim-ref-cand')
  await expect(cands).toHaveCount(2, { timeout: 60_000 })                                                  // both land as candidates
  const ver = async () => (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0]
  expect((await ver()).anim_ref_asset_id).toBeNull()                                                       // nothing is picked for the author
  await expect(page.locator('.anim-ref-slot[data-side="front"]')).toContainText('none yet')
  const [a, b] = [(await cands.nth(0).getAttribute('data-id'))!, (await cands.nth(1).getAttribute('data-id'))!]
  await cands.nth(0).locator('button', { hasText: 'Front' }).click()
  await expect.poll(async () => (await ver()).anim_ref_asset_id).toBe(a)
  await expect(page.locator('.anim-ref-slot[data-side="front"] img')).toHaveAttribute('src', new RegExp(a))
  await expect(cands).toHaveCount(1)                                                                       // a picked one leaves the strip
  await page.locator(`[data-testid="anim-ref-candidates"] .anim-ref-cand[data-id="${b}"]`).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Use as the A-pose back/ }).click()
  await expect.poll(async () => (await ver()).anim_ref_back_asset_id).toBe(b)
  await expect(page.locator('.anim-ref-slot[data-side="back"] img')).toHaveAttribute('src', new RegExp(b))
  // ✕ on the back slot clears it: the picture is a candidate again
  await page.locator('.anim-ref-slot[data-side="back"] .slot-clear button').click()
  await expect.poll(async () => (await ver()).anim_ref_back_asset_id).toBeNull()
  await expect(page.locator(`[data-testid="anim-ref-candidates"] .anim-ref-cand[data-id="${b}"]`)).toBeVisible()
  // Discard: the candidate goes to the Trash
  await page.locator(`[data-testid="anim-ref-candidates"] .anim-ref-cand[data-id="${b}"] button[aria-label="Discard"]`).click()
  await expect(page.locator(`[data-testid="anim-ref-candidates"] .anim-ref-cand[data-id="${b}"]`)).toHaveCount(0)
  await expect.poll(async () => (await api<{ trashed_at: string | null }>('GET', `/assets/${b}`)).trashed_at).toBeTruthy()
})

test('the body fitted to the animation reference (CA1b, D104): Fit the body measures the reference and the proportions follow, the height stays (World’s Sheet, B2a)', async ({ page }) => {
  test.setTimeout(90_000)
  const name = `Ines ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const ref = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  type ProfileLite = { id: string; versions: { id: string; body_fit_from: string | null; body_points: { pose: number[][] } | null; anim_ref_note: string | null
    body: { height_m: number; neck: number; shoulders: number; hips: number; elbow: number; figure: string; hand_rest: { preset: string } } | null }[] }
  const p = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', appearance: `${name}, a mechanic` })
  await api('PUT', `/story/profiles/${p.id}/versions/v1/anim-ref`, { side: 'front', asset_id: ref })           // the author's pick (D161: an untouched body is fitted at once)
  await openLibrary(page, 'character', p.id)
  await expect.poll(async () => (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0].body_fit_from, { timeout: 60_000 }).toBe(ref)
  type JobLite = { status: string; origin: { surface: string; ref: string } | null }
  const fits = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.filter((j) => j.origin?.surface === 'body_fit' && j.origin.ref === p.id)
  await page.locator('.cast-body button', { hasText: /^Fit the body to the animation reference/ }).click()   // and by hand, again
  await expect.poll(async () => (await fits()).map((j) => j.status).join(','), { timeout: 60_000 }).toBe('done,done')
  const body = (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0].body!
  expect(body.height_m).toBe(1.75)                                                                    // the author's: unchanged
  expect(body.neck).toBeGreaterThan(1.3)                                                              // the fake reference's long neck (0.16 of the height; ×1 an adult's, S3)
  expect(body.elbow).toBeCloseTo(0.5, 2)                                                              // CS1 (S6): the fake's elbows halfway
  const v = (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0]
  expect(v.body_points?.pose.length).toBe(18); expect(v.anim_ref_note).toBeNull()                     // CS1: the points kept; the fake stands in the A-pose (S8)
  await expect(page.locator('.cast-body')).toContainText('Proportions fitted to the animation reference')
  await expect(page.locator('.cast-body')).toContainText(`×${body.neck.toFixed(2)}`)                     // the neck slider shows the fitted factor
  // CS1 (U18, S2): the character's figure and its hands at rest are on the sheet
  await expect(page.locator('.cast-body [aria-label="figure"] button[aria-pressed="true"]')).toHaveText('♀')
  await page.locator('.cast-body select[aria-label="hands at rest"]').selectOption('fist')
  await expect.poll(async () => (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0].body?.hand_rest.preset, { timeout: 10_000 }).toBe('fist')
})

test('the skeleton bench (proto01_UIcast CS2, D190, D191): Figure | Skeleton opens the reference with SDPose\'s points and the figure\'s, a hip dragged refits the body as it is let go, a part locked stays, the guide follows a motion (World’s Sheet, B2a)', async ({ page }) => {
  test.setTimeout(120_000)
  const name = `Bea ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const ref = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  type Body = { torso: number; legs: number; neck: number; locks: string[] }
  type ProfileLite = { id: string; versions: { id: string; body_fit_from: string | null; body: Body | null; body_points: { pose: number[][]; sdpose?: { pose: number[][] } } | null }[] }
  const p = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', appearance: `${name}, a baker` })
  await api('PUT', `/story/profiles/${p.id}/versions/v1/anim-ref`, { side: 'front', asset_id: ref })
  await openLibrary(page, 'character', p.id)
  await page.locator('.cast-body button', { hasText: /^Fit the body to the animation reference/ }).click()
  const prof = async () => (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0]
  await expect.poll(async () => (await prof()).body_points?.pose.length ?? 0, { timeout: 60_000 }).toBe(18)
  const fitted = (await prof()).body!, read = (await prof()).body_points!.pose[8][1]
  await clayTab(page, 'Skeleton')                                                                       // D190 → RS1: Clay's Skeleton part
  await expect(page).toHaveURL(/\/v1\/clay\/skeleton$/)                                                 // the hash keeps the part
  const bench = page.locator('.skel-bench')
  await expect(bench.locator('.skel-ref circle.white')).toHaveCount(18 + 42, { timeout: 15_000 })   // the body's 18 and both hands' 21 (the fake has no feet)
  await expect(bench.locator('.skel-ref circle.blue')).toHaveCount(18)
  await expect(page.locator('.skel-parts h4')).toContainText(`${name}'s skeleton`)
  await expect(page.locator('.skel-parts .skel-row[data-row="neck"] .mono')).toContainText('cm')
  // a hip dragged down (SDPose put it high): let go, the body is fitted and kept (D191: no Fit again) — a longer torso, shorter legs
  for (const k of [8, 11]) {                                                                          // by the white ring's edge (the figure's blue dot sits in its middle)
    // the ring must be what is under the pointer: until a drop's refit lands the figure's blue dot lies off the ring's middle, and a drag that takes
    // the dot sets and locks a part instead (2026-12-28: pressed 51 ms after a drop whose refit took 107 ms; "1 point moved" is said at the drop)
    let at = { x: 0, y: 0 }
    await expect.poll(async () => {
      const box = (await bench.locator(`.skel-ref circle.white[data-k="${k}"]`).first().boundingBox())!
      at = { x: box.x + box.width * 0.15, y: box.y + box.height / 2 }
      return page.evaluate(([x, y, i]) => !!document.elementFromPoint(x as number, y as number)?.matches(`.skel-ref circle.white[data-k="${i}"]`), [at.x, at.y, k])
    }, { timeout: 10_000 }).toBe(true)
    const refit = page.waitForResponse((r) => r.url().endsWith('/body/refit'))
    await page.mouse.move(at.x, at.y); await page.mouse.down()
    await page.mouse.move(at.x, at.y + 25, { steps: 5 }); await page.mouse.up()
    await refit
  }
  await expect.poll(async () => (await prof()).body!.torso, { timeout: 10_000 }).toBeGreaterThan(fitted.torso)
  await expect(bench.locator('[data-testid="skel-kept"]')).toContainText('2 points moved by hand')
  await expect(bench.locator('.skel-foot button', { hasText: /^Fit again/ })).toHaveCount(0)
  expect((await prof()).body!.legs).toBeLessThan(fitted.legs)
  expect((await prof()).body_points!.pose[8][1]).toBeGreaterThan(read + 5)                           // the author's point kept…
  expect((await prof()).body_points!.sdpose!.pose[8][1]).toBeCloseTo(read, 1)                         // …and SDPose's own read beside it
  // a part locked keeps its value through a fit; the others refit around it (the factors only fix proportions)
  const movedTorso = (await prof()).body!.torso
  await page.locator('.skel-parts .skel-row[data-row="neck"] button.lock').click()
  await expect.poll(async () => (await prof()).body!.locks, { timeout: 10_000 }).toContain('neck')
  const neck = (await prof()).body!.neck
  await bench.locator('.skel-foot button', { hasText: /^Back to SDPose/ }).click()                    // kept at once (D191)
  await expect.poll(async () => (await prof()).body!.torso, { timeout: 10_000 }).toBeLessThan(movedTorso - 0.1)   // SDPose's hips again: the torso back down
  expect((await prof()).body!.neck).toBe(neck)
  await expect(bench.locator('[data-testid="skel-kept"]')).toContainText("SDPose's points")
  // the shell (D136 U6): Pixal3D on the reference in the background under full; greyed under open (DINOv3)
  if (env().variant === 'open') await expect(bench.locator('.skel-foot button', { hasText: /^Make the shell/ })).toBeDisabled()   // greyed: no model in this build
  else {
    await bench.locator('.skel-foot button', { hasText: /^Make the shell/ }).click()
    await expect.poll(async () => ((await prof()) as unknown as { shell_asset_id: string | null }).shell_asset_id, { timeout: 30_000 }).toBeTruthy()
    await expect(bench.locator('.skel-foot')).toContainText('shell')
    await expect(bench.locator('.skel-pane.ref .tools button', { hasText: 'shell' })).toBeEnabled()          // D140: the shell over the picture
  }
  // the guide follows a motion; the bench closes back to the sheet
  await bench.locator('.skel-motions button', { hasText: 'walk' }).click()
  await expect(bench.locator('.skel-guide img.pose')).toHaveCount(1, { timeout: 20_000 })
  await page.screenshot({ path: 'node_modules/.e2e/cs2-bench.png' })
  await clayTab(page, 'Figure')                                                                          // D190 → RS1: the way back is the part
  await expect(page.locator('[data-testid="world-clay-builder"]')).toBeVisible()
  await expect(page).toHaveURL(/\/v1\/clay$/)
  await expect(page.locator('[data-testid="world-clay"] canvas').first()).toBeVisible({ timeout: 20_000 })   // the bench back in the centre (RS1)
})

test('the skeleton bench zooms (D227, proto01_rig 01 FD1, FD2, FD5): the plain wheel zooms about the pointer and Fit returns; a hand framed in one click; a point named under the pointer; the hands hidden and shown; a dragged point shows the loupe; a drag on the picture pans; Read the hands closer (E83, D228) (Clay › Skeleton)', async ({ page }) => {
  test.setTimeout(120_000)
  const name = `Zed ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const ref = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  const p = await api<{ id: string }>('POST', '/story/profiles', { name, cls: 'character', appearance: `${name}, a clockmaker` })
  await api('PUT', `/story/profiles/${p.id}/versions/v1/anim-ref`, { side: 'front', asset_id: ref })
  await openLibrary(page, 'character', p.id)
  await page.locator('.cast-body button', { hasText: /^Fit the body to the animation reference/ }).click()
  await expect.poll(async () => (await api<{ versions: { body_points: { pose: number[][] } | null }[] }>('GET', `/story/profiles/${p.id}`)).versions[0].body_points?.pose.length ?? 0, { timeout: 60_000 }).toBe(18)
  await clayTab(page, 'Skeleton')
  const bench = page.locator('.skel-bench'), svg = bench.locator('[data-testid="skel-ref-svg"]'), bar = bench.locator('[data-testid="skel-zoom"]')
  const zoom = async () => parseFloat(((await bar.locator('[data-testid="zoom-of"]').textContent()) ?? '×1').slice(1))
  const centre = async (l: import('@playwright/test').Locator) => { const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2, b.width] }
  await expect(bench.locator('.skel-ref circle.white')).toHaveCount(18 + 42, { timeout: 15_000 })
  const fit = await svg.getAttribute('viewBox')
  expect(await zoom()).toBe(1)
  // the plain wheel about the nose: it stays under the pointer, its ring keeps its size on screen
  const nose = bench.locator('.skel-ref circle.white[data-key="pose"][data-k="0"]')
  const n0 = await centre(nose)
  await page.mouse.move(n0[0], n0[1])
  for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(120) }
  await expect.poll(zoom).toBeGreaterThan(2)
  const n1 = await centre(nose)
  expect(Math.hypot(n1[0] - n0[0], n1[1] - n0[1])).toBeLessThan(4)
  expect(Math.abs(n1[2] - n0[2])).toBeLessThan(1.5)
  await bar.locator('button', { hasText: /^Fit$/ }).click()
  await expect(svg).toHaveAttribute('viewBox', fit!)
  // one click to the left hand; the left wrist named under the pointer
  await bar.locator('button[data-frame="lhand"]').click()
  await expect.poll(zoom).toBeGreaterThan(1.5)
  // the fake puts a hand's wrist on the body's: either ring may be on top — both are the character's left (the hand list by its nearer wrist)
  const lwb = (await bench.locator('.skel-ref circle.white[data-key="pose"][data-k="7"]').boundingBox())!
  await page.mouse.move(lwb.x + lwb.width * 0.12, lwb.y + lwb.height / 2)                                // by the ring's edge: the figure's blue dot sits in its middle
  await expect(bench.locator('[data-testid="skel-point"]')).toHaveText(/^left (wrist|hand · wrist)$/)
  // a drag on the picture (not on a point) pans: the view moves, its size stays
  const v0 = (await svg.getAttribute('viewBox'))!.split(' ').map(Number), sb = (await svg.boundingBox())!
  await page.mouse.move(sb.x + 6, sb.y + 6); await page.mouse.down(); await page.mouse.move(sb.x + 66, sb.y + 46, { steps: 5 }); await page.mouse.up()
  const v1 = (await svg.getAttribute('viewBox'))!.split(' ').map(Number)
  expect(v1[0]).toBeLessThan(v0[0]); expect(v1[1]).toBeLessThan(v0[1]); expect(v1[2]).toBeCloseTo(v0[2], 3)
  // the hands' points hidden and shown
  await bar.locator('button[data-group="hands"]').click()
  await expect(bench.locator('.skel-ref circle.white[data-key^="hand"]')).toHaveCount(0)
  await bar.locator('button[data-group="hands"]').click()
  await expect(bench.locator('.skel-ref circle.white[data-key^="hand"]')).toHaveCount(42)
  // a point dragged at Fit shows the loupe beside the pointer; let go, it goes
  await bar.locator('button', { hasText: /^Fit$/ }).click()
  const kb = (await nose.boundingBox())!, k0 = [kb.x + kb.width * 0.15, kb.y + kb.height / 2]           // by the ring's edge (the blue dot is its middle)
  await page.mouse.move(k0[0], k0[1]); await page.mouse.down(); await page.mouse.move(k0[0] + 6, k0[1] + 6, { steps: 5 })
  const loupe = bench.locator('[data-testid="skel-loupe"]')
  await expect(loupe).toBeVisible()
  const lb = (await loupe.boundingBox())!
  expect(k0[0] + 6 >= lb.x && k0[0] + 6 <= lb.x + lb.width && k0[1] + 6 >= lb.y && k0[1] + 6 <= lb.y + lb.height).toBe(false)   // beside the pointer, not under it
  await page.screenshot({ path: 'node_modules/.e2e/d227-loupe.png' })
  await page.mouse.move(k0[0], k0[1], { steps: 3 }); await page.mouse.up()
  await expect(loupe).toHaveCount(0)
  // E83 (D228): Read the hands closer ▶ — each hand read again on a crop round its points (keypoints jobs with a crop), the new points
  // fitted and kept, SDPose's first read kept beside (Back to SDPose's points)
  type BP = { versions: { body_points: { hand_left: number[][]; sdpose?: { hand_left?: number[][] } } | null }[] }
  const bp = async () => (await api<BP>('GET', `/story/profiles/${p.id}`)).versions[0].body_points!
  const handsBefore = JSON.stringify((await bp()).hand_left)
  await bench.locator('.skel-foot button', { hasText: /^Read the hands closer/ }).click()
  await expect.poll(async () => JSON.stringify((await bp()).hand_left), { timeout: 30_000 }).not.toBe(handsBefore)
  expect(JSON.stringify((await bp()).sdpose?.hand_left)).toBe(handsBefore)
  type JobR = { items: { recipe: { kind: string; crop?: number[] | null; boxes?: boolean } }[] }
  const cropped = (await api<JobR>('GET', '/jobs')).items.filter((j) => j.recipe.kind === 'keypoints' && j.recipe.crop)
  expect(cropped.length).toBeGreaterThanOrEqual(2)
  expect(cropped.every((j) => j.recipe.boxes === false && j.recipe.crop!.length === 4)).toBe(true)
})

test("the hands and feet after D230 (proto01_rig 02 SB5; RG3, D187–D191): the Skeleton part is Body · Shell — the hand's and foot's numbers in the Body's Inspector (a human hand started, four fingers, the left unlinked); Shell › hand shows the clay hand on the arm; Shell › shoe: a plain foot, a stiff sole, the shoe rigged or missed, its ankle dragged and placed by hand on both sides; the Humanoid switch (Clay)", async ({ page }) => {
  test.setTimeout(120_000)
  const name = `Grisk ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const ref = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  type Shape = { count: number; fingers: Record<string, { lengths: number[] }> }
  type V = { id: string; shell_asset_id: string | null; body: { hand_shape: { right: Shape; left: Shape | null } | null; foot_shape: { right: { stiff: boolean } } | null } | null }
  const p = await api<{ id: string }>('POST', '/story/profiles', { name, cls: 'character', appearance: `${name}, a gaunt grey ghoul with long bony fingers` })
  await api('PUT', `/story/profiles/${p.id}/versions/v1/anim-ref`, { side: 'front', asset_id: ref })   // fitted at once; the shell follows the fit (D183)
  const ver = async () => (await api<{ versions: V[] }>('GET', `/story/profiles/${p.id}`)).versions[0]
  await expect.poll(async () => (await ver()).shell_asset_id, { timeout: 60_000 }).toBeTruthy()
  await openLibrary(page, 'character', p.id)
  await clayTab(page, 'Skeleton')
  const bench = page.locator('.skel-bench'), panel = page.locator('[data-testid="rig-panel"]')
  await expect(panel.locator('[data-testid="rig-parts"] button')).toHaveText(['Body', 'Shell'])     // D230: the Hands and Feet & legs parts retired
  // D232: the fit's and the shell's run forms in the panel — the fit's switches kept on the version at once (the next fit and every refit
  // run with them); Pixal3D's own stages behind the shell form's *more*, the texture switch kept on the version's mesh settings
  // D233: the rack under it — every other value of the calculation in groups; a measure's weight set to 0 kept; defaults puts it back
  type Fit = { fit: { w_palm: number; conf: number; arms_close: number } | null; mesh: { texture: boolean; remesh: number } | null }
  const fitOf = async () => (await api<{ versions: Fit[] }>('GET', `/story/profiles/${p.id}`)).versions[0]
  const fitForm = panel.locator('[data-testid="fit-run-form"]'), shellForm = panel.locator('[data-testid="rig-shell-form"]')
  await expect(fitForm.locator('[data-field="conf"] input')).toHaveValue('0.3')
  const rack = panel.locator('[data-testid="fit-rack"]')
  await rack.locator('[data-testid="fit-rack-toggle"]').click()
  await expect(rack.locator('.rack-group h5')).toHaveText(['the read', 'the points', 'how much each measure counts', 'the figure', "the pull's targets", "a human's limits", 'the solver', 'the checks', 'the sole', 'the stance'])
  await expect(rack.locator('[data-field="arms_close"] input')).toHaveValue('0.1')
  await rack.locator('[data-field="w_palm"] input').fill('0'); await rack.locator('[data-field="w_palm"] input').press('Enter')
  await expect.poll(async () => (await fitOf()).fit?.w_palm ?? 1, { timeout: 10_000 }).toBe(0)
  await expect(rack.locator('[data-testid="fit-rack-toggle"]')).toContainText('1 changed')
  await page.screenshot({ path: 'node_modules/.e2e/d233-rack.png' })
  await rack.locator('[data-testid="fit-rack-defaults"]').click()
  await expect.poll(async () => (await fitOf()).fit?.w_palm ?? 0, { timeout: 10_000 }).toBe(1)
  await rack.locator('[data-testid="fit-rack-toggle"]').click()
  // D234: Read the hands closer's rack and the guide's — each value kept on the version at once
  type G = { fit: { closer_crop_px: number } | null; guide: { lens_mm: number } | null }
  const gOf = async () => (await api<{ versions: G[] }>('GET', `/story/profiles/${p.id}`)).versions[0]
  const closer = panel.locator('[data-testid="closer-rack"]'), guide = panel.locator('[data-testid="guide-rack"]')
  await closer.locator('[data-testid="closer-rack-toggle"]').click()
  await closer.locator('[data-field="closer_crop_px"] input').fill('1024'); await closer.locator('[data-field="closer_crop_px"] input').press('Enter')
  await expect.poll(async () => (await gOf()).fit?.closer_crop_px ?? 0, { timeout: 10_000 }).toBe(1024)
  await closer.locator('[data-testid="closer-rack-toggle"]').click()
  await guide.locator('[data-testid="guide-rack-toggle"]').click()
  await expect(guide.locator('.rack-group h5')).toHaveText(['the guide', "the hands' fit", 'the wrist', 'the fingers'])
  await expect(guide.locator('[data-field="roll_step"] input')).toHaveValue('30')
  await guide.locator('[data-field="lens_mm"] input').fill('85'); await guide.locator('[data-field="lens_mm"] input').press('Enter')
  await expect.poll(async () => (await gOf()).guide?.lens_mm ?? 0, { timeout: 10_000 }).toBe(85)
  await page.screenshot({ path: 'node_modules/.e2e/d234-guide-rack.png' })
  await guide.locator('[data-testid="guide-rack-toggle"]').click()
  await expect(panel.locator('[data-testid="fit-report"]')).toContainText('worst')
  await expect(shellForm.locator('[data-field="structure_steps"]')).toHaveCount(0)
  await shellForm.locator('[data-testid="run-more"]').click()
  await expect(shellForm.locator('[data-field="remesh"] input')).toHaveValue('768')
  await shellForm.locator('[data-field="texture"] button').click()
  await page.screenshot({ path: 'node_modules/.e2e/d232-forms.png' })
  await shellForm.locator('[data-testid="run-more"]').click()
  // the hand's numbers in the Body's Inspector: a human hand started, four fingers, the left hand unlinked
  await page.locator('.skel-parts button', { hasText: /^Start from a human hand/ }).click()
  await expect.poll(async () => (await ver()).body?.hand_shape?.right.count ?? null, { timeout: 10_000 }).toBe(5)
  await page.locator('[data-testid="rig-count"] button', { hasText: '4' }).click()
  await expect.poll(async () => (await ver()).body!.hand_shape!.right.count, { timeout: 10_000 }).toBe(4)
  await page.locator('.skel-parts button', { hasText: /^Unlink the left hand/ }).click()
  await expect.poll(async () => (await ver()).body!.hand_shape!.left?.count ?? null, { timeout: 10_000 }).toBe(4)
  // D236: the figure in scenes — the Body's motion rack in the Inspector, kept on the body
  const motionRack = page.locator('.skel-parts [data-testid="motion-rack"]')
  await motionRack.locator('[data-testid="motion-rack-toggle"]').click()
  await expect(motionRack.locator('[data-field="gaze_yaw"] input')).toHaveValue('80')
  await motionRack.locator('[data-field="gaze_yaw"] input').fill('40'); await motionRack.locator('[data-field="gaze_yaw"] input').press('Enter')
  type MB = { versions: { body: { motion?: { gaze_yaw: number } | null } | null }[] }
  await expect.poll(async () => (await api<MB>('GET', `/story/profiles/${p.id}`)).versions[0].body?.motion?.gaze_yaw ?? 0, { timeout: 10_000 }).toBe(40)
  await page.screenshot({ path: 'node_modules/.e2e/d236-motion-rack.png' })
  // D234: the shell's automatic weights' rack in the Shell part's Inspector — kept on the shell rig
  await panel.locator('[data-testid="rig-parts"] button', { hasText: 'Shell' }).click()
  const shellRack = page.locator('.skel-parts [data-testid="shell-rack"]')
  await shellRack.locator('[data-testid="shell-rack-toggle"]').click()
  await expect(shellRack.locator('[data-field="hybrid_smooth"] input')).toHaveValue('24')
  await shellRack.locator('[data-field="hybrid_smooth"] input').fill('40'); await shellRack.locator('[data-field="hybrid_smooth"] input').press('Enter')
  await expect.poll(async () => (await api<{ hybrid_smooth: number }>('GET', `/story/profiles/${p.id}/versions/v1/shell-rig`)).hybrid_smooth, { timeout: 10_000 }).toBe(40)
  await expect(shellRack.locator('[data-testid="shell-rack-toggle"]')).toContainText('1 changed')
  await expect(shellRack.locator('.rack-group h5')).toContainText(['placing the shell', 'the shoe'])   // D236
  await page.screenshot({ path: 'node_modules/.e2e/d234-shell-rack.png' })
  // Shell › hand: the clay hand on the shell's arm
  await panel.locator('[data-testid="rig-parts"] button', { hasText: 'Shell' }).click()
  await bench.locator('[data-testid="shell-view"] button[data-view="hand"]').click()
  await expect(bench.locator('[data-testid="rig-hand-3d"] canvas')).toHaveCount(1)
  await expect(page.locator('.skel-parts h4')).toContainText(`${name}'s hands`)
  await page.screenshot({ path: 'node_modules/.e2e/sb5-hand.png' })
  // Shell › shoe: a plain foot started, its sole made stiff (D189); the shoe rigged or missed on the (fake) shell
  await bench.locator('[data-testid="shell-view"] button[data-view="shoe"]').click()
  await page.locator('.skel-parts button', { hasText: /^Start from a plain foot/ }).first().click()
  await expect.poll(async () => (await ver()).body?.foot_shape?.right.stiff ?? null, { timeout: 10_000 }).toBe(false)
  await page.locator('[data-testid="rig-sole"] button', { hasText: 'stiff' }).click()
  await expect.poll(async () => (await ver()).body?.foot_shape?.right.stiff ?? null, { timeout: 10_000 }).toBe(true)
  await expect(bench.locator('[data-testid="rig-shoe-state"]')).toContainText(/rigged|misses the shoe/, { timeout: 20_000 })
  // D191: the shoe view's ankle is the skeleton's — dragged, it is placed by hand (both ankles while the feet are linked, the other mirrored)
  type Off = { joint_offsets?: Record<string, number[]> }
  const ankle = (await page.waitForFunction(() => (window as unknown as { __loom2RigShoe?: { screen: (k: string) => [number, number] | null } }).__loom2RigShoe?.screen('ankle') ?? null, null, { timeout: 20_000 }).then((h) => h.jsonValue())) as [number, number]
  await page.mouse.move(ankle[0], ankle[1]); await page.mouse.down()
  await page.mouse.move(ankle[0] - 30, ankle[1] - 20, { steps: 6 }); await page.mouse.up()
  await expect.poll(async () => Object.keys(((await ver()).body as Off | null)?.joint_offsets ?? {}).sort().join(','), { timeout: 10_000 }).toBe('l_ankle,r_ankle')
  const offs = ((await ver()).body as Off).joint_offsets!
  expect(offs.l_ankle[0]).toBeCloseTo(-offs.r_ankle[0], 3)
  await expect(bench.locator('[data-testid="rig-shoe-state"]')).toContainText('the ankle placed by hand', { timeout: 20_000 })
  await page.screenshot({ path: 'node_modules/.e2e/sb5-shoe.png' })
  await panel.locator('[data-testid="rig-parts"] button', { hasText: 'Body' }).click()
  await expect(bench.locator('.skel-ref circle.white').first()).toBeVisible({ timeout: 15_000 })        // the body's view as it was
  // RG4 (D187 R6): the Humanoid switch — the parts range wider, no adult's warning
  await page.locator('.skel-parts [data-testid="humanoid"] button', { hasText: 'humanoid' }).click()
  await expect.poll(async () => ((await ver()).body as { humanoid?: boolean } | null)?.humanoid ?? false, { timeout: 10_000 }).toBe(true)
  await expect(page.locator('.skel-parts .skel-status')).toContainText('a humanoid')
  await expect(page.locator('.skel-parts .skel-row[data-row="upper_arm"] input[type=range]')).toBeVisible()
  expect(await page.locator('.skel-parts input[aria-label="leg length"]').getAttribute('min')).toBe('0.4')
})

test("the skeleton changed (proto01_UIcast CS3, D136 U19): a final's character layer stamps its body per frame; Cast's skeleton changing under it shows on the layer, nothing done by itself — Re-render draws the guide again and performs it; Apply from the playhead keys the skeleton (the frames before it held) and performs again (Shots, B2a)", async ({ page }) => {
  test.setTimeout(150_000)
  const stageName = `Skeleton ${Date.now().toString(36)}`
  await clayShot(page, stageName)
  const dialog = page.locator('.modal.ask')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  const img = await freePicture()
  type Prof = { id: string; name: string; revision: number; versions: { id: string; body: Record<string, unknown> | null }[] }
  const who = await api<Prof>('POST', '/story/profiles', { name: `Skel ${Date.now().toString(36)}`, cls: 'character', hero_asset_id: img, appearance: 'a courier' })
  const setNeck = async (neck: number) => {
    const p = await api<Prof>('GET', `/story/profiles/${who.id}`)
    await api('PATCH', `/story/profiles/${who.id}`, { revision: p.revision, versions: [{ id: 'v1', body: { ...(p.versions[0].body ?? { height_m: 1.7 }), neck } }] })
  }
  await setNeck(1.0)                                                                                        // the body first: a touched body is not fitted to the pick (D161)
  await api('PUT', `/story/profiles/${who.id}/versions/v1/anim-ref`, { side: 'front', asset_id: img })
  await libAdd(page, 'figures', who.name)                                                        // D183: the figure is the character's from the ＋
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 12))   // 9 frames at F16: one batch
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await dialog.locator('button.primary').click()
  await finalRows(page)
  await expect(page.locator('.final-section .final-row')).toBeVisible({ timeout: 60_000 })
  type Lay = { id: string; kind: string; object_id: string | null; status: string; frames_done: number; body: Record<string, unknown> | null; body_hashes: string[]; batches: { job_id: string }[]; job_ids: string[]; guide_asset_id: string | null }
  const stage = (await api<{ items: { id: string; name: string }[] }>('GET', '/stages')).items.find((x) => x.name === stageName)!
  const fin = (await api<{ items: { id: string; layers: Lay[] }[] }>('GET', `/finals?stage_id=${stage.id}`)).items[0]
  const figOf = async () => (await api<{ layers: Lay[] }>('GET', `/finals/${fin.id}`)).layers.find((l) => l.kind === 'figure')!
  const first = await figOf()
  expect(first.body?.neck).toBe(1.0); expect(first.body_hashes).toHaveLength(9); expect(new Set(first.body_hashes).size).toBe(1)
  const row = page.locator('.final-section li[data-kind="figure"]')
  await expect(row.locator('.skeleton-changed')).toHaveCount(0)
  await row.locator('button', { hasText: 'Perform' }).click()
  await expect.poll(async () => { const p = await figOf(); return `${p.status} ${p.frames_done}` }, { timeout: 60_000 }).toBe('done 9')
  // Cast's skeleton changes under the drawn layer: the layer says so, nothing runs by itself
  const performed = await figOf()
  await setNeck(1.4)
  await expect(row.locator('.skeleton-changed')).toBeVisible({ timeout: 15_000 })
  expect((await figOf()).job_ids).toEqual(performed.job_ids)                                                 // nothing queued by itself
  await page.screenshot({ path: 'node_modules/.e2e/cs3-skeleton-changed.png' })
  // Re-render with the new skeleton: the guide drawn again (the server encodes it again) and the whole layer performed again
  const guide1 = (await figOf()).guide_asset_id
  await expect(row.locator('.status')).toHaveText(/done · 9 frames/, { timeout: 15_000 })                   // the panel has caught up with the run
  await row.locator('.skeleton-changed').click()
  await page.locator('.ctx-menu button.item', { hasText: /^Re-render with the new skeleton/ }).click()
  await expect.poll(async () => (await figOf()).body?.neck, { timeout: 30_000 }).toBe(1.4)
  await expect.poll(async () => { const p = await figOf(); return `${p.status} ${p.frames_done} ${p.batches[0].job_id !== performed.batches[0].job_id}` }, { timeout: 60_000 }).toBe('done 9 true')
  const rerendered = await figOf()
  expect(rerendered.guide_asset_id).not.toBe(guide1)
  await expect(row.locator('.skeleton-changed')).toHaveCount(0)
  // changed again, applied from the playhead: the frames before it keep the skeleton they were drawn with (keys), Cast's from it
  await setNeck(0.8)
  await expect(row.locator('.skeleton-changed')).toBeVisible({ timeout: 15_000 })
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setFrame: (f: number) => void } }).__loom2Stage.setFrame(6))
  await expect(row.locator('.status')).toHaveText(/done · 9 frames/, { timeout: 15_000 })
  await row.locator('.skeleton-changed').click()
  await page.locator('.ctx-menu button.item', { hasText: /^Apply from the playhead \(frame 6\)/ }).click()
  await expect(dialog).toContainText(/keep the skeleton they were drawn with/)
  await dialog.locator('button.primary').click()
  await expect.poll(async () => { const p = await figOf(); return `${p.status} ${p.frames_done} ${p.batches[0].job_id !== rerendered.batches[0].job_id}` }, { timeout: 60_000 }).toBe('done 9 true')
  const after = await figOf()
  expect(after.body_hashes.slice(0, 4)).toEqual(Array(4).fill(after.body_hashes[0])); expect(after.body_hashes[4]).not.toBe(after.body_hashes[0])   // F16: frame 6 is the 5th
  type Doc = { objects: { id: string; kind: string }[]; keyframes: { skeleton?: Record<string, { frame: number; body: { neck?: number } | null }[]> } }
  const doc = await api<Doc>('GET', `/stages/${stage.id}`)
  const fid = doc.objects.find((o) => o.kind === 'mannequin')!.id
  expect(doc.keyframes.skeleton?.[fid]?.map((k) => [k.frame, k.body?.neck ?? null])).toEqual([[0, 1.4], [6, null]])
  await expect(row.locator('.skeleton-changed')).toHaveCount(0)
  await toLevel(page, 'clay')
  await expect(page.locator('.stage-tl .tl-row', { hasText: /skeleton/ })).toBeVisible()                   // the keys on the figure's skeleton row (Clay's timeline)
  await page.screenshot({ path: 'node_modules/.e2e/cs3-skeleton-keys.png' })
})

test('a test animation in Cast (CA0, 01 step 2): Test it draws a turn on the spot from the body here, the pose-driven model performs it with the reference, the clip lands beside the reference (World’s Sheet, B2a)', async ({ page }) => {
  test.setTimeout(120_000)
  const name = `Bram ${Date.now().toString(36)}`
  const src = { id: await freePicture() }
  const ref = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  type ProfileLite = { id: string; revision: number; versions: { id: string; anim_test_clip_id: string | null }[] }
  const p = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', appearance: `${name}, an old captain` })
  await api('PATCH', `/story/profiles/${p.id}`, { revision: p.revision, versions: [{ id: 'v1', body: { height_m: 1.9, build: 'broad', head: 1, torso: 1, shoulders: 1, arms: 1, legs: 1, attachments: [] } }] })
  await api('PUT', `/story/profiles/${p.id}/versions/v1/anim-ref`, { side: 'front', asset_id: ref })
  await openMake(page, 'character', p.id)                                                               // C0 (Q2): the A-pose slots under Make's sheet
  await expect(page.locator('.anim-ref-slot[data-side="test"]')).toContainText('none yet')
  await page.locator('.anim-ref button', { hasText: /^Test it/ }).click()
  const dialog = page.locator('.modal.ask')
  await expect(dialog).toContainText(/a turn on the spot/i)
  await dialog.locator('button.primary').click()
  await expect.poll(async () => (await api<ProfileLite>('GET', `/story/profiles/${p.id}`)).versions[0].anim_test_clip_id, { timeout: 90_000 }).toBeTruthy()
  type JobLite = { recipe: { guide?: { asset_id: string; kind: string }; start_asset?: string; frames?: number }; origin: { surface: string } | null }
  const job = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.origin?.surface === 'anim_test')!
  expect(job.recipe.start_asset).toBe(ref)
  type Guide = { kind: string; frames: number; params: { keypoints: number[][][][] } }
  const guide = await api<Guide>('GET', `/assets/${job.recipe.guide!.asset_id}`)
  expect(guide.kind).toBe('video')
  expect(guide.params.keypoints.length).toBe(guide.frames)
  expect(guide.params.keypoints.every((f) => f.length === 1)).toBe(true)                         // one figure in every frame
  await expect(page.locator('.anim-ref-slot[data-side="test"] img')).toBeVisible({ timeout: 15_000 })
})

test('the motion library (CA1, 01 step 5; U5b G8): the starter folder\'s clips listed in the Motion section, one previewed and applied to a figure at the playhead as a clip block with its root motion — no keys baked, the range as it was (Shots, B2a)', async ({ page }) => {
  await clayShot(page, 'Motion test')
  const who = await addCharacter(page)                        // a character's figure, selected (D183)
  await section(page, 'motion')
  const lib = page.locator('.motion-lib')
  await lib.locator('.motion-file-head', { hasText: 'test_rig' }).click()                       // the e2e tree's starter folder holds the test rig
  await expect(lib.locator('.motion-clip')).toHaveCount(2)
  await lib.locator('.motion-clip', { hasText: 'Walk_RM' }).click()
  await expect(lib.locator('.motion-clip', { hasText: 'Walk_RM' })).toContainText('moves')
  await expect(lib.locator('.motion-preview')).toContainText('25 frames at 24 fps · unreal · 0.96 m')
  await lib.locator('label', { hasText: /^ ?foot lock/ }).locator('input').uncheck()               // the test rig's hips glide without stepping: the root motion as made
  type Doc = { id: string; name: string; range: { end: number }; objects: { id: string; transform: { pos: number[] } }[]; keyframes: { objects: Record<string, unknown[]> }
    tracks: Record<string, { source: { kind: string; clip: string }; start: number; length: number; foot_lock: boolean }[]> }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Motion test')!
  const range = (await doc()).range.end
  await lib.locator('button', { hasText: new RegExp(`^Apply to ${who.name}`) }).click()
  await expect.poll(async () => Object.values((await doc()).tracks ?? {})[0]?.length ?? 0, { timeout: 15_000 }).toBe(1)
  const d = await doc()
  const b = Object.values(d.tracks)[0][0]
  expect([b.source.kind, b.source.clip, b.start, b.length, b.foot_lock]).toEqual(['library', 'Walk_RM', 0, 25, false])
  expect(Object.keys(d.keyframes.objects ?? {})).toHaveLength(0)                                // a block, not baked keys
  expect(d.range.end).toBe(range)                                                               // F37: the range never moves by itself
  type Fig = { transform: { pos: number[] }; pose: { joints: Record<string, number[]> } }
  const at = (f: number) => page.evaluate((fr) => (window as unknown as { __loom2Stage: { sampleAt: (f: number) => Promise<{ objects: Fig[] }> } }).__loom2Stage.sampleAt(fr), f)
  const [p0, p24] = [(await at(0)).objects[0], (await at(24)).objects[0]]
  expect(p24.transform.pos[2] - p0.transform.pos[2]).toBeCloseTo(0.958, 2)                      // 1 m of the rig's hips, scaled by the hip heights
  expect(Object.keys(p24.pose.joints)).toHaveLength(12)
  await expect(page.locator('.tl-bar.block', { hasText: 'Walk_RM' })).toBeVisible()                // the block on the figure's track
  await page.screenshot({ path: 'node_modules/.e2e/ca1-motion-library.png' })
})

test('the Detailed level (CA1, 01 §9a; U18 every figure): a figure switched to ♂ follows its joints with the starter set\'s mannequin, a fist is keyed as its own bones, and the passes still render (Shots, B2a)', async ({ page }) => {
  await clayShot(page, 'Detail test')
  await addCharacter(page)                                                                       // D183: a character's figure
  type Doc = { name: string; objects: { detail: string | null; pose: { extra: Record<string, number[]> } | null }[] }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Detail test')!
  await expect.poll(async () => (await doc())?.objects[0]?.detail ?? null, { timeout: 10_000 }).toBe('female')   // U18 (proto01_UIcast): a new figure is the Detailed ♀
  await section(page, 'motion')
  await expect(page.locator('.detail-level .segmented button')).toHaveText(['♀', '♂'])                            // no Simple level any more
  await page.locator('.detail-level .segmented button', { hasText: '♂' }).click()
  await expect.poll(async () => (await doc())?.objects[0]?.detail ?? null, { timeout: 10_000 }).toBe('male')
  // the mannequin loads from the starter folder (the e2e tree's test rig carries a skinned mesh); then the fist is the finger bones' turns
  await expect.poll(async () => {
    await page.locator('.detail-level .kv', { hasText: 'right hand' }).locator('button', { hasText: /^fist$/ }).click()
    return Object.keys((await doc())?.objects[0]?.pose?.extra ?? {}).sort().join(',')
  }, { timeout: 15_000 }).toBe('index_01_r,index_02_r,index_03_r,pinky_01_r')
  // the passes render with the mannequin in them (D121: the Clay level's foot)
  await toLevel(page, 'clay')
  await propsTab(page, 'render')                                                                             // K9b: the passes are Properties' Render tab
  await page.locator('[data-testid="render-passes"] button.primary', { hasText: /^Render passes/ }).click()
  await expect(page.locator('[data-testid="render-passes"] [data-passes-state]')).toContainText(/\d+ passes at \d+×\d+/, { timeout: 30_000 })   // rendered: 'Camera 1 · 5 passes at 1280×720 · current'
  await page.screenshot({ path: 'node_modules/.e2e/ca1-detailed.png' })
})

test("fingers as joints (D240, proto02 04 Q23 (a)): in pose mode a finger joint's dot takes the rotate rings, its turn is kept with the pose as a hand preset's is, Straighten lays it flat (Clay)", async ({ page }) => {
  await clayShot(page, 'Finger test')
  await addCharacter(page)                                                                       // a Detailed ♀ figure, selected (U18)
  type Doc = { name: string; objects: { pose: { extra: Record<string, number[]> } | null }[] }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Finger test')
  type Hooks = { fingerAt: (b: string) => { x: number; y: number } | null; turnHeldFinger: (d: number) => boolean; gizmoMode: () => string }
  await section(page, 'motion')
  await page.locator('.pose-pill button').click()
  await expect(page.locator('.pose-pill button')).toHaveClass(/active/)
  // the mannequin loads from the starter folder (the test rig has index and pinky joints); its finger dots show in pose mode
  await expect.poll(() => page.evaluate((b) => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.fingerAt(b), 'index_02_r'), { timeout: 15_000 }).not.toBeNull()
  const at = (await page.evaluate((b) => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.fingerAt(b), 'index_02_r'))!
  await page.mouse.click(at.x, at.y)
  const row = page.locator('[data-testid="pose-finger"]')
  await expect(row).toHaveAttribute('data-bone', 'index_02_r')
  await expect(row).toContainText('right index · middle joint')
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.gizmoMode())).toBe('rotate')
  // the rings turned (the hook turns the held joint as a drag of the rings would) — kept with the pose, one undo step
  expect(await page.evaluate(() => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.turnHeldFinger(40))).toBe(true)
  await expect.poll(async () => (await doc())?.objects[0]?.pose?.extra?.index_02_r ?? null, { timeout: 10_000 }).not.toBeNull()
  const turned = (await doc())!.objects[0].pose!.extra.index_02_r
  expect(turned.some((v) => Math.abs(v) > 5)).toBe(true)
  await expect(row).toContainText('°')
  await page.screenshot({ path: 'node_modules/.e2e/d240-finger.png' })
  // Straighten (the row's button; also the figure's right-click): flat on its rest
  await page.locator('button.cmd-btn', { hasText: /^Straighten$/ }).first().click()
  await expect.poll(async () => (await doc())?.objects[0]?.pose?.extra?.index_02_r ?? null, { timeout: 10_000 }).toEqual([0, 0, 0])
})

test("groups in a final (D239): a block parented to another block is on the plate with it — the inspector says how each is drawn in a final (Clay)", async ({ page }) => {
  await clayShot(page, 'Group test')
  await libAdd(page, 'blocks', 'block'); await libAdd(page, 'blocks', 'block')
  type Doc = { name: string; objects: { id: string; name: string; kind: string; parent: string | null }[] }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Group test')
  await expect.poll(async () => (await doc())?.objects.filter((o) => o.kind === 'prop').length ?? 0, { timeout: 10_000 }).toBe(2)
  const [first, second] = (await doc())!.objects.filter((o) => o.kind === 'prop')
  const row = page.locator('[data-testid="object-in-final"]')
  await expect(row).toHaveAttribute('data-how', 'plate')                                       // the selected (second) block: scenery
  await expect(row).toContainText('on the plate (scenery)')
  await page.locator('.kv', { hasText: /^parent/ }).locator('select').selectOption(first.id)    // parented to the first block
  await expect.poll(async () => (await doc())!.objects.find((o) => o.id === second.id)?.parent ?? null, { timeout: 10_000 }).toBe(first.id)
  await expect(row).toContainText(`on the plate, with ${first.name}`)
  await page.screenshot({ path: 'node_modules/.e2e/d239-group.png' })
})

test('a floor path (CA1, 01 step 5): the Path tool adds the floor points clicked to the selected figure\'s path, and a clip applied along it walks it with the feet locked (Shots, B2a)', async ({ page }) => {
  await clayShot(page, 'Path test')
  const who = await addCharacter(page)                        // a character's figure, selected (D183)
  await page.locator('button.cmd-btn[aria-label^="Path (click the floor"]').first().click()
  const canvas = page.locator('canvas.stage-canvas')
  const box = (await canvas.boundingBox())!
  for (const [fx, fy] of [[0.45, 0.8], [0.5, 0.7], [0.6, 0.65]]) await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
  type Doc = { name: string; objects: { path: number[][] | null; transform: { pos: number[] } }[]; keyframes: { objects: Record<string, { frame: number; transform: { pos: number[]; rot: number[] } }[]> } }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Path test')
  await expect.poll(async () => (await doc())?.objects[0]?.path?.length ?? 0, { timeout: 10_000 }).toBe(3)
  await section(page, 'motion')
  const lib = page.locator('.motion-lib')
  await lib.locator('.motion-file-head', { hasText: 'test_rig' }).click()
  await lib.locator('.motion-clip', { hasText: 'Walk_RM' }).click()
  await expect(lib.locator('label', { hasText: new RegExp(`^ ?along ${who.name}'s path`) })).toBeVisible()
  await lib.locator('button', { hasText: new RegExp(`^Apply to ${who.name}`) }).click()
  await expect.poll(async () => Object.values(((await doc()) as unknown as { tracks?: Record<string, unknown[]> })?.tracks ?? {})[0]?.length ?? 0, { timeout: 15_000 }).toBe(1)   // U5b: a clip block
  const d = (await doc())!
  const first = await page.evaluate(() => (window as unknown as { __loom2Stage: { sampleAt: (f: number) => Promise<{ objects: { transform: { pos: number[] } }[] }> } }).__loom2Stage.sampleAt(0))
  const p0 = d.objects[0].path![0]
  expect(Math.hypot(first.objects[0].transform.pos[0] - p0[0], first.objects[0].transform.pos[2] - p0[1])).toBeLessThan(0.05)   // it starts at the path's start
  await expect(page.locator('.toast')).toContainText(/along its path, feet locked/)
  // a pose preset on the keyed figure is a key at the playhead (before CA1 it changed only the unkeyed pose, which the keys hide)
  type Key = { frame: number; correction?: boolean; pose: { preset: string; joints: Record<string, number[]> } | null }
  await libAdd(page, 'poses', 'point')                                                       // the pose tiles sit behind the Motion section's + (D119 SC2)
  await expect.poll(async () => { const k = Object.values((await doc())?.keyframes.objects ?? {})[0] as unknown as Key[]; return k?.find((x) => x.frame === 0)?.correction ?? null }, { timeout: 10_000 }).toBe(true)   // C2: a pose over a block is a correction
  const k0 = (Object.values((await doc())!.keyframes.objects)[0] as unknown as Key[]).find((x) => x.frame === 0)!
  expect(Object.keys(k0.pose!.joints).length).toBeGreaterThan(0)                              // the joints the preset moves against the clip's pose at that frame, laid over it
})

test('a set from an image (D120, SC3): a Bin picture becomes a relief set on the stage with the picture camera active, its lens and budget in its row (Shots, B2a)', async ({ page }) => {
  const photo = (await api<{ items: AssetLite[] }>('GET', '/assets?folder=all&kind=image&sort=created_asc&limit=1')).items[0].id   // the project's first photo
  await api('POST', '/assets/duplicate', { ids: [photo] })                                                                   // its copy the newest in Imports: no other scenario's picture is picked
  const made = await clayShot(page, 'Relief test')
  const dialog = page.locator('.modal.ask')
  await section(page, 'scene')
  const setJobsBefore = (await api<{ items: { kind: string }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'image_to_set').length
  await libAction(page, 'places', /^Set from an image/)                          // opens the Bin with the hint
  const bin = page.locator('.dock .bin')
  await expect(bin).toBeVisible()
  await drawerHome(page, 'world/sketches')
  await bin.locator('.bin-bar .segmented button', { hasText: 'pictures' }).click(); await drawerListed(page)
  const picking = bin.locator('.bin-bar .picking')
  await expect(picking).toContainText('picking for: Add to the stage (a set from this image)')                               // the pick started from the panel
  const tile = bin.locator('.bin-grid .w-tile').first()
  await expect(tile).toBeVisible()
  const corner = tile.locator('.b-corner[aria-label="Add to the stage (a set from this image)"]')
  await expect(corner).toBeVisible()
  await page.keyboard.press('Escape')                                                                                         // Escape ends the pick
  await expect(picking).toHaveCount(0)
  await expect(corner).toHaveCount(0)
  await libAction(page, 'places', /^Set from an image/)                          // again
  await expect(picking).toHaveCount(1)
  await tile.click({ button: 'right' })                                                                                       // a right-click ends it too — and still opens every verb
  await expect(page.locator('.ctx-menu button.item', { hasText: /a set from this image/ })).toBeVisible()
  await expect(picking).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.ctx-menu')).toHaveCount(0)
  await libAction(page, 'places', /^Set from an image/)                          // a third time: the corner button
  await corner.click()
  const ask = page.locator('[data-testid="set-image-sheet"]')                                                                // D123: the lens is asked first; RS9 (A18): with the relief and the decimation
  await expect(ask).toContainText("A set from this image — the picture's lens")
  await expect(ask.locator('[data-testid="set-image-form"] .run-row[data-field="decimation"] input')).toHaveValue('2')      // the fit's declared default
  await page.screenshot({ path: 'node_modules/.e2e/rs9-set-image.png' })
  await page.keyboard.press('Escape')                                                                                         // cancelled: nothing queued
  await expect(ask).toHaveCount(0)
  await page.waitForTimeout(300)
  expect((await api<{ items: { kind: string }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'image_to_set').length).toBe(setJobsBefore)
  await libAction(page, 'places', /^Set from an image/)
  await corner.click()
  const lensIn = ask.locator('input[aria-label="the picture\'s lens"]')
  await lensIn.fill('5 mm wide')                                                                                              // not a lens: said, and asked again
  await ask.locator('button.primary').click()
  await expect(ask).toContainText('"5 mm wide" is not a lens')                                                             // said in the sheet, still open
  await expect(lensIn).toHaveValue('5 mm wide')
  await lensIn.fill('')                                                                                                       // empty: MoGe reads it
  await ask.locator('button.primary', { hasText: 'Make the set' }).click()                                                    // the job through the fake engine
  await expect(bin.locator('.bin-bar .picking')).toHaveCount(0)                                                                // the pick ends with it
  const row = page.locator('.outl-row[data-row="object"]', { has: page.locator('.kind', { hasText: 'set' }) })
  await expect(row).toHaveCount(1, { timeout: 30_000 })                                                                      // the stage reloaded with it
  await expect(row.locator('.name')).toHaveText('Picture set')
  const cam = page.locator('.outl-row[data-row="camera"]', { has: page.locator('.name', { hasText: 'Picture camera' }) })
  await expect(cam).toHaveCount(1)
  await expect(cam).toHaveClass(/cam-active/)                                                                                 // the picture's camera is the active one
  await row.locator('.name').click()
  const editor = page.locator('.sel-editor.stage-insp')
  await expect(editor).toContainText(/° wide · Picture camera/)                                                               // the default lens: the fake's relief has no UVs
  await expect(editor.locator('[data-budget]')).toHaveAttribute('data-budget', 'within')
  await expect(editor.locator('[data-level]')).toHaveText(/^as it came/)                                                     // SC3d: no floor to lay it level by
  await editor.locator('button', { hasText: /^Look through the picture/ }).click()
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Doc = { objects: { id: string; plate_asset_id?: string | null; kind: string; preset: string | null; locked: boolean; asset_id: string | null; plate_camera_id: string | null; lens_deg: number | null; floor_y: number | null }[]; cameras: { id: string; name: string; focal_mm: number; pos: number[] }[]; active_camera: string }
  const doc = (await api<{ items: (Doc & { name: string })[] }>('GET', '/stages')).items.find((s) => s.name === 'Relief test')!
  const set = doc.objects.find((o) => o.kind === 'set')!
  expect(set.preset).toBe('image'); expect(set.locked).toBe(true); expect(set.asset_id).toBeTruthy(); expect(set.lens_deg).toBe(60); expect(set.floor_y).toBe(-1)
  const pc = doc.cameras.find((c) => c.id === set.plate_camera_id)!
  expect(pc.name).toBe('Picture camera'); expect(pc.pos[1]).toBe(1); expect(doc.active_camera).toBe(pc.id)
  // SC3b: the relief catches the figures' shadows (a shadow-only copy over the picture) and the picture stands behind it, at its far depth
  type Layers = { surfaces: number; catchers: number; backdrop: { w: number; h: number; z: number } | null }
  const setId = set.id
  const layers = () => page.evaluate((id) => (window as unknown as { __loom2Stage: { imageSetLayers: (i: string) => Layers | null } }).__loom2Stage.imageSetLayers(id), setId)
  await expect.poll(async () => { const l = await layers(); return !!l?.backdrop && l.catchers === l.surfaces && l.surfaces > 0 }, { timeout: 15_000 }).toBe(true)
  const l0 = (await layers())!
  const plate = await api<{ w: number; h: number }>('GET', `/assets/${set.plate_asset_id}`)
  expect(l0.backdrop!.z).toBeLessThan(0); expect(Math.abs(l0.backdrop!.w / l0.backdrop!.h - plate.w / plate.h)).toBeLessThan(0.01)   // behind the picture camera, the picture's shape
  // the lens corrected and the set rebuilt in place: the same set, a new relief, the camera's focal following
  await row.locator('.name').click()                                                                                       // its row again (Look through selected the camera)
  const lensField = page.locator('.sel-editor.stage-insp input[aria-label="the picture\'s lens"]')
  await expect(lensField).toHaveValue('60')
  const rebuild = page.locator('.sel-editor.stage-insp button', { hasText: /^Rebuild with this lens/ })
  await expect(rebuild).toBeDisabled()                                                                                      // nothing to change yet
  await lensField.fill('75')
  await rebuild.click()
  const stageDoc = async () => (await api<{ items: (Doc & { name: string })[] }>('GET', '/stages')).items.find((s) => s.name === 'Relief test')!
  await expect.poll(async () => (await stageDoc()).objects.find((o) => o.id === setId)?.lens_deg, { timeout: 30_000 }).toBe(75)
  const doc2 = await stageDoc()
  const set2 = doc2.objects.find((o) => o.id === setId)!
  expect(doc2.objects.filter((o) => o.kind === 'set')).toHaveLength(1); expect(set2.asset_id).not.toBe(set.asset_id)
  expect(doc2.cameras.find((c) => c.id === set.plate_camera_id)!.focal_mm).toBeLessThan(pc.focal_mm)                    // a wider lens, a shorter focal
  await expect(page.locator('.outl-row[data-row="object"]', { has: page.locator('.kind', { hasText: 'set' }) })).toHaveCount(1)
  // SC3e: the final's plate is the picture — Stage renders it with the layers' passes (no Klein still, no job), its still the set's picture
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 3))   // F16: 0, 1.5, 3
  const shotJobs = async () => (await api<{ items: { kind: string }[] }>('GET', '/jobs')).items.filter((j) => j.kind === 'stage_shot' && JSON.stringify(j).includes(made.stage)).length
  const shotsBefore = await shotJobs()
  await api('PUT', `/story/shots/${made.shot}/versions/v1/source`, { stage_id: made.stage, camera_id: set2.plate_camera_id })   // Shots makes a final through the shot's camera: the picture's
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await expect(dialog).toContainText(/the plate from the picture set's picture/)
  await dialog.locator('button.primary').click()
  type FinP = { id: string; frames: number; layers: { id: string; method: string; status: string; frames_done: number; still_asset_id: string | null }[] }
  const finOf = async () => (await api<{ items: FinP[] }>('GET', `/finals?stage_id=${doc2.id}`)).items[0]
  await expect.poll(async () => { const f = await finOf(); const p = f?.layers.find((x) => x.id === 'plate'); return p ? `${p.method} ${p.status} ${p.frames_done}/${f.frames}` : '' }, { timeout: 60_000 })
    .toBe('picture done 3/3')
  const fin = await finOf()
  expect(fin.layers.find((x) => x.id === 'plate')!.still_asset_id).toBe(set2.plate_asset_id)
  expect(await shotJobs()).toBe(shotsBefore)                                                                                // no Klein still was queued
  const means = await page.evaluate(async ([port, token, fid, pic]) => {                                                    // the frame is the set's picture, not the dark
    const mean = async (path: string) => {
      const bmp = await createImageBitmap(await (await fetch(`http://127.0.0.1:${port}${path}`, { headers: { 'X-Loom-Token': token } })).blob())
      const c = new OffscreenCanvas(64, 36); const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0, 64, 36)
      const px = g.getImageData(8, 6, 48, 24).data                                                                            // the middle: the edges are the backdrop's margin
      const m = [0, 0, 0]
      for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) m[k] += px[i + k] / (px.length / 4)
      return m
    }
    return [await mean(`/finals/${fid}/layers/plate/frames/0`), await mean(`/assets/${pic}/file`)]
  }, [env().port, env().token, fin.id, set2.plate_asset_id] as const)
  expect(Math.max(...means[0].map((v, k) => Math.abs(v - means[1][k])))).toBeLessThan(24)
  await finalRows(page)
  await expect(page.locator('.final-section li[data-kind="plate"] .status')).toHaveText(/done · 3 frames/)
  await expect(page.locator('.final-section li[data-kind="plate"] img.still')).toBeVisible()
})

test('the things of a picture set (D123, SC3c): picked on the picture, kept by name, renamed; Make cleans the plate, rebuilds the relief and models each thing (Shots, B2a)', async ({ page }) => {
  test.setTimeout(150_000)
  type JobL = { id: string; kind: string; status: string; recipe: { mode?: string; points?: { label: number }[] }; origin?: { surface?: string } | null; result: Record<string, unknown> | null }
  const jobs = async () => (await api<{ items: JobL[] }>('GET', '/jobs')).items
  const name = `Things ${Date.now().toString(36)}`
  const stg = await api<{ id: string }>('POST', '/stages', { name })
  const img = (await sketchPics(40))[0]
  const made = await api<{ job_id: string }>('POST', `/stages/${stg.id}/image-set`, { asset_id: img.id, lens_deg: 70 })
  await expect.poll(async () => (await jobs()).find((j) => j.id === made.job_id)?.status, { timeout: 30_000 }).toBe('done')
  type SetDoc = { objects: { id: string; kind: string; preset: string | null; plate_asset_id?: string | null; asset_id: string | null; things?: { id: string; name: string; mesh_asset_id: string | null }[] }[] }
  const theSet = async () => (await api<SetDoc>('GET', `/stages/${stg.id}`)).objects.find((o) => o.kind === 'set' && o.preset === 'image')!
  const before = await theSet()
  await clayOn(page, stg.id, name)
  await section(page, 'scene')
  const row = page.locator('.outl-row[data-row="object"]', { has: page.locator('.kind', { hasText: 'set' }) })
  const editor = page.locator('.sel-editor.stage-insp')
  const openRow = async () => { if (!(await editor.locator('.set-things').isVisible())) await row.locator('.name').click(); await expect(editor.locator('.set-things')).toBeVisible() }
  await openRow()
  await expect(editor.locator('.set-things')).toContainText('none picked')
  await expect(editor.getByRole('button', { name: /^Make the things/ })).toBeDisabled()
  await editor.getByRole('button', { name: 'Things in the picture…' }).click()
  const sheet = page.locator('.modal.things-sheet')
  await expect(sheet).toBeVisible()
  const canvas = sheet.locator('.things-pic canvas')
  await expect.poll(async () => (await canvas.boundingBox())?.width ?? 0).toBeGreaterThan(100)
  const box = (await canvas.boundingBox())!
  const status = sheet.locator('.things-status')
  await expect(status).toHaveText('click a thing')
  await canvas.click({ position: { x: box.width * 0.5, y: box.height * 0.6 } })                       // SAM 3 finds the thing (the fake engine's mask)
  await expect(status).toHaveAttribute('data-state', 'found', { timeout: 30_000 })
  await canvas.click({ position: { x: box.width * 0.1, y: box.height * 0.1 }, button: 'right' })       // a right-click: not it — found again with both points
  await expect.poll(async () => (await jobs()).filter((j) => j.kind === 'segment' && j.origin?.surface === 'set_thing_find').map((j) => (j.recipe.points ?? []).map((p) => p.label).join(',')))
    .toContain('1,0')
  await expect(status).toHaveAttribute('data-state', 'found', { timeout: 30_000 })
  await sheet.locator('input[aria-label="the thing\'s name"]').fill('Crate')
  await sheet.getByRole('button', { name: 'Keep as a thing' }).click()
  await expect(sheet.locator('.things-kept')).toContainText('1 kept')
  await expect(sheet.locator('.things-kept')).toHaveAttribute('title', 'Crate')
  await expect(sheet.locator('.things-kept')).toHaveAttribute('data-shadows', /^(shown|none)$/)          // D124: read after the keep (the fake's flat picture: none)
  await expect(status).toHaveText('click a thing')                                                     // the points cleared for the next one
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  expect((await theSet()).things?.map((t) => t.name)).toEqual(['Crate'])
  await openRow()
  await expect(editor.locator('.thing-row')).toHaveCount(1)
  await editor.locator('.thing-row button[aria-label="Rename Crate"]').click()                           // renamed through the dialog
  const ask = page.locator('.modal.ask')
  await ask.locator('input').fill('Wooden crate')
  await ask.locator('button.primary').click()
  await expect.poll(async () => (await theSet()).things?.[0]?.name).toBe('Wooden crate')
  await openRow()
  const make = editor.getByRole('button', { name: /^Make the things/ })
  if (JSON.parse(process.env.LOOM2_E2E ?? '{}').variant === 'open') {                                  // D17 / D26: no Pixal3D — said on the button, nothing made
    await expect(make).toBeDisabled()
    await expect(make).toHaveAttribute('title', /Pixal3D/)
    return
  }
  await expect(make).toBeEnabled()
  await make.click()                                                                                   // the Fill, then the rebuild and the model it queues
  await expect.poll(async () => (await theSet()).plate_asset_id, { timeout: 60_000 }).not.toBe(before.plate_asset_id)   // rebuilt from the clean plate
  const after = await theSet()
  expect(after.asset_id).not.toBe(before.asset_id)
  const clean = await api<{ lineage_kind: string; parents: string[] }>('GET', `/assets/${after.plate_asset_id}`)
  expect(clean.lineage_kind).toBe('clean-plate'); expect(clean.parents).toEqual([img.id])
  await expect.poll(async () => (await jobs()).find((j) => j.kind === 'image_to_mesh' && j.origin?.surface === 'set_thing_model')?.status, { timeout: 60_000 }).toBe('done')
})

test('the preset sets and stand-ins retired (RS8, G1, Q22): a template saved with a room and a crate arrives as blocks of their bounds; the Library offers one block, its scale read as its size (Shots, B2a)', async ({ page }) => {
  const tag = Date.now().toString(36)
  const T = (pos: number[], scale = [1, 1, 1]) => ({ pos, rot: [0, 0, 0], scale })
  const old = [{ id: 'set_old', kind: 'set', name: 'Kitchen', preset: 'room', transform: T([0, 0, 0]), visible: true, locked: false, colour_id: 1 },
    { id: 'prop_old', kind: 'prop', name: 'Crate', preset: 'crate', transform: T([1, 0, 0.5]), visible: true, locked: false, colour_id: 2 }]
  const kept = (await api<{ templates: { name: string; objects: unknown[] }[] }>('GET', '/project/stage-templates')).templates
  await api('PUT', '/project/stage-templates', { templates: [...kept, { name: `Old kitchen ${tag}`, objects: old }] })   // as a template saved before RS8
  const read = (await api<{ templates: { name: string; objects: { kind: string; preset: string | null; name: string }[] }[] }>('GET', '/project/stage-templates')).templates.find((t) => t.name === `Old kitchen ${tag}`)!
  expect(read.objects.map((o) => `${o.kind}:${o.preset}:${o.name}`)).toEqual(['prop:block:Kitchen · floor', 'prop:block:Kitchen · back wall', 'prop:block:Kitchen · side wall', 'prop:block:Crate'])
  await clayShot(page, `Blocks ${tag}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await section(page, 'scene')
  const lib = page.locator('[data-testid="assemble"]')                                                          // PW1 (D272): the Assemble library
  await lib.locator('.lib-sources button[data-source="places"]').click()
  await expect(lib.locator('.lib-shelf button.preset-icon[aria-label^="room"]')).toHaveCount(0)                 // no preset set left: a set is a World place's
  await lib.locator('.lib-sources button[data-source="blocks"]').click()
  await expect(lib.locator('.lib-shelf button.preset-icon')).toHaveCount(1)                                        // the block alone
  await libAdd(page, 'templates', `Old kitchen ${tag}`)
  await expect(page.locator('.outl-row[data-kind="prop"]')).toHaveCount(4)
  const crate = page.locator('.outl-row[data-kind="prop"]', { hasText: 'Crate' })
  await expect(async () => {
    if (!/active/.test((await crate.getAttribute('class')) ?? '')) await crate.click()
    await expect(page.locator('.sel-editor.stage-insp h4')).toContainText('Crate', { timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  const insp = page.locator('.sel-editor.stage-insp')
  await expect(insp.locator('h4')).toContainText('prop · block')
  await expect(insp).toContainText('size (m)')
  await page.screenshot({ path: 'node_modules/.e2e/rs8-blocks.png' })
})

test('the one timeline and transport (D121 AW2): Clay keys the camera on its row, drags a key and the range on the ruler, removes a key; the transport keys move the playhead (Shots, B2a)', async ({ page }) => {
  await clayShot(page, 'Timeline test')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await addCharacter(page)                                                                       // D183: a character's figure
  type Doc = { name: string; range: { start: number; end: number }; keyframes: { camera: Record<string, { frame: number }[]> } }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Timeline test')!
  const camFrames = async () => (Object.values((await doc()).keyframes?.camera ?? {})[0] ?? []).map((k) => k.frame)
  const tl = page.locator('.stage-timeline')
  const camRow = tl.locator('.tl-row[data-row^="cam:"]')
  await expect(camRow.locator(".tl-key")).toHaveCount(0)                                                    // nothing keyed: U5e — the camera's track is a row of its own, empty
  await tl.locator('button', { hasText: /^Key camera$/ }).click()
  await tl.locator('.frame-field').fill('8'); await tl.locator('.frame-field').dispatchEvent('change')
  await tl.locator('button', { hasText: /^Key camera$/ }).click()
  await expect(camRow.locator('.tl-key')).toHaveCount(2)
  await expect.poll(camFrames, { timeout: 10_000 }).toEqual([0, 8])
  // the span is [0, 132] for a 0–120 range: drag the key at 8 twelve frames right on its row
  const span = 132
  const track = (await camRow.locator('.tl-track').boundingBox())!
  const kb = (await camRow.locator('.tl-key').nth(1).boundingBox())!
  await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2)
  await page.mouse.down()
  await page.mouse.move(kb.x + kb.width / 2 + (12 * track.width) / span, kb.y + kb.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(camFrames, { timeout: 10_000 }).toEqual([0, 20])
  // the range's end dragged on the ruler to frame 60
  const ruler = (await tl.locator('.tl-ruler').boundingBox())!
  const out = (await tl.locator('.tl-handle.out').boundingBox())!
  await page.mouse.move(out.x + out.width / 2, out.y + out.height / 2)
  await page.mouse.down()
  await page.mouse.move(ruler.x + (60 * ruler.width) / span, out.y + out.height / 2, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await doc()).range.end, { timeout: 10_000 }).toBe(60)
  // the drag's menu equivalent (D32): the key at 20 moved to the playhead by its right-click
  await tl.locator('.frame-field').fill('30'); await tl.locator('.frame-field').dispatchEvent('change')
  await camRow.locator('.tl-key').nth(1).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Move this key to the playhead (frame 30)' }).click()
  await expect.poll(camFrames, { timeout: 10_000 }).toEqual([0, 30])
  // a key removed by its right-click
  await camRow.locator('.tl-key').nth(1).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Remove this key' }).click()
  await expect.poll(camFrames, { timeout: 10_000 }).toEqual([0])
  // the one transport's keys at Clay: End → the range's end, Home → its start, → a frame on, Alt+← back to the key at 0
  await tl.locator('.counter').click()
  await page.keyboard.press('End')
  await expect(tl.locator('.frame-field')).toHaveValue('60')
  await page.keyboard.press('Home')
  await expect(tl.locator('.frame-field')).toHaveValue('0')
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight')
  await expect(tl.locator('.frame-field')).toHaveValue('2')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(tl.locator('.frame-field')).toHaveValue('0')
  await page.screenshot({ path: 'node_modules/.e2e/d121-timeline-clay.png' })
  // D121 (AW4): the camera chrome — the PiP of the active camera in the free view (a click looks through), the pill's lens, the readout
  const pipFrame = page.locator('.stage-host .pip-frame')
  await expect(pipFrame).toBeVisible()
  await expect(pipFrame).toContainText('Camera 1 · 35 mm')
  const hook = () => page.evaluate(() => (window as unknown as { __loom2Stage: { pipRect: () => unknown } }).__loom2Stage.pipRect())
  expect(await hook()).not.toBeNull()
  // the PiP's cost on a busier stage (three figures, two blocks): the viewport's frame time without and with it (CPU and GPU, Edge's ANGLE)
  await libAdd(page, 'blocks', 'block'); await addCharacter(page); await addCharacter(page); await libAdd(page, 'blocks', 'block')   // D183: two characters' figures
  await page.locator('#anim-sec-scene .col-sec-head').click()                                              // C1: Clay's column has no Shot section
  const ms = await page.evaluate(() => { const h = (window as unknown as { __loom2Stage: { frameTime: (n: number, on: boolean) => number } }).__loom2Stage; h.frameTime(10, true); return [h.frameTime(60, false), h.frameTime(60, true), h.frameTime(60, false), h.frameTime(60, true)] })
  console.log(`[aw4] viewport frame time (headless Edge, the median of five batches of 60, twice): ${ms[0].toFixed(3)} / ${ms[2].toFixed(3)} ms without the PiP, ${ms[1].toFixed(3)} / ${ms[3].toFixed(3)} ms with it`)
  expect(Math.min(ms[1], ms[3])).toBeLessThan(Math.max(ms[0], ms[2]) * 1.5 + 0.5)                       // a loose bound here; the 20 % bar is judged on the numbers
  await page.locator('.cam-pill button[aria-label="Cameras and lens"]').click()
  await page.locator('.ctx-menu button.item', { hasText: /^50 mm$/ }).click()
  await expect(page.locator('.stage-host .lens-readout')).toHaveText('50 mm')
  await expect(page.locator('.cam-pill .cam-pill-main')).toContainText('50 mm')
  await expect(pipFrame).toContainText('Camera 1 · 50 mm')
  await pipFrame.click()                                                                                    // looks through
  await expect(page.locator('.cam-pill .cam-pill-main')).toHaveClass(/active/)
  await expect(pipFrame).toHaveCount(0)                                                                     // no PiP while looking through
  await page.locator('.cam-pill .cam-pill-main').click()                                                    // back to the free view
  await expect(pipFrame).toBeVisible()
  await page.locator('.stage-strip button[aria-label^="Picture-in-picture"]').click()                      // the strip's toggle
  await expect(pipFrame).toHaveCount(0)
  expect(await hook()).toBeNull()
  await page.locator('.stage-strip button[aria-label^="Picture-in-picture"]').click()
  await expect(pipFrame).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/d121-camera-chrome.png' })
})

test('the Shots board (D125 SP3): the shots in the Flow\'s order with their steps; a cell runs its step for its shot — Frame opens Image on it, Stage links a camera without a second shot, Approved marks it final; the Flow cards show the steps (the Flow\'s List view, B2a)', async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string }
  const a = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `Board A ${tag}`, text: 'a courier at a door' })
  const b = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'dialogue', title: `Board B ${tag}` })
  await api('PATCH', `/story/flow/nodes/${b.id}`, { lines: [{ speaker: null, text: 'Hello.', audio_asset_id: null, audio_text: null }] })
  const g = (await api<{ graph: { revision: number; start: string | null; edges: { from: string; port: string; to: string }[] } }>('GET', '/story/flow')).graph
  const start = g.start ?? (await api<{ id: string }>('POST', '/story/flow/nodes', { type: 'start' })).id
  const g2 = (await api<{ graph: { revision: number; edges: { from: string; port: string; to: string }[] } }>('GET', '/story/flow')).graph
  await api('PUT', '/story/flow/graph', { revision: g2.revision, edges: [...g2.edges.filter((e) => e.from !== start), { from: start, port: 'out', to: a.id }, { from: a.id, port: 'out', to: b.id }] })
  const stage = await api<{ id: string; cameras: { id: string }[] }>('POST', '/stages', { name: `Board stage ${tag}` })
  await openShell(page, 'shots/flow')
  await page.locator('[data-testid="shots-flow-strip"] button', { hasText: 'List' }).click()          // D157 Q11: the board is the Flow's List view
  const board = page.locator('[data-testid="shots-board"]')
  const ids = async () => board.locator('tr.row').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-id')))
  await expect.poll(async () => { const r = await ids(); return r.indexOf(a.shot_id) >= 0 && r.indexOf(a.shot_id) < r.indexOf(b.shot_id) }).toBe(true)   // the Flow's order
  const rowA = board.locator(`tr.row[data-id="${a.shot_id}"]`), rowB = board.locator(`tr.row[data-id="${b.shot_id}"]`)
  await expect(rowA.locator('button[data-step="frame"]')).toHaveClass(/owed/)
  await expect(rowB.locator('button[data-step="lines"]')).toHaveClass(/done/)
  await expect(rowB.locator('button[data-step="voice"]')).toHaveClass(/owed/)
  // Stage: Link a stage camera… — the shot's version takes the camera, no second shot
  const before = (await api<{ items: unknown[] }>('GET', '/story/shots')).items.length
  await rowB.locator('button[data-step="stage"]').click()
  const sheet = page.locator('.modal.link-stage')
  await expect(sheet).toBeVisible()
  await sheet.locator('select#link-stage').selectOption(stage.id)
  await sheet.locator('button.primary', { hasText: 'Link' }).click()
  type ShotLite = { versions: { stage_id: string | null; camera_id: string | null; state: string; clip_id: string | null }[] }
  await expect.poll(async () => (await api<ShotLite>('GET', `/story/shots/${b.shot_id}`)).versions[0].camera_id).toBe(stage.cameras[0].id)
  expect((await api<{ items: unknown[] }>('GET', '/story/shots')).items.length).toBe(before)
  await expect(rowB.locator('button[data-step="stage"]')).toHaveClass(/done/)
  // Approved: a clip on A (the fake engine), then the cell marks it final — at its draft size (D125 #6)
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: 'board' }, stage: false, origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })).jobs[0]
  await expect.poll(async () => (await api<ShotLite>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  await expect(rowA.locator('button[data-step="clip"]')).toHaveClass(/done/, { timeout: 15_000 })
  expect(job.id).toBeTruthy()
  await rowA.locator('button[data-step="approved"]').click()
  await page.locator('.modal.ask button.primary').click()
  await expect.poll(async () => (await api<ShotLite>('GET', `/story/shots/${a.shot_id}`)).versions[0].state).toBe('final')
  await expect(rowA.locator('button[data-step="approved"]')).toHaveClass(/done/)
  // the Flow: the node cards show the steps
  await page.locator('[data-testid="shots-flow-strip"] button', { hasText: 'Canvas' }).click()
  await expect(page.locator(`.flow-node[data-id="${a.id}"] .pill`, { hasText: 'approved' })).toHaveClass(/done/)
})

test('readiness in World (D125 SP5, B2a): the header says what the character owes; the Inspector lists the shots that use it and how, a click opens one in Shots; the voice item makes a voice that is the character\'s — a second one too', async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string }
  type StageLite = { id: string; cameras: { id: string }[]; objects: unknown[] }
  const img = await freePicture()
  const name = `Ready ${tag}`
  const prof = await api<{ id: string }>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: img, appearance: 'a wiry courier in a grey coat' })
  const talk = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'dialogue', title: `Talk ${tag}` })
  await api('PATCH', `/story/flow/nodes/${talk.id}`, { lines: [{ speaker: prof.id, text: 'Hello.', audio_asset_id: null, audio_text: null }] })
  const walk = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `Walk ${tag}` })
  const st = await api<StageLite>('POST', '/stages', { name: `Ready stage ${tag}` })
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [{ id: `obj_${tag}`, kind: 'mannequin', preset: 'adult', name, profile_id: prof.id }] })
  await api('PUT', `/story/shots/${walk.shot_id}/versions/v1/source`, { stage_id: st.id, camera_id: st.cameras[0].id })
  await openShell(page, `world/character/${prof.id}/v1`)
  const ready = page.locator('[data-testid="world-readiness"]')
  await expect(ready).toContainText('✓ hero')
  await expect(ready.locator('.w-ready-item.owed', { hasText: 'A-pose front' })).toBeVisible()
  await expect(ready.locator('.w-ready-item', { hasText: 'voice' })).not.toContainText('✓')                     // optional: not made yet
  const uses = page.locator('[data-testid="world-uses"]')
  await expect(uses).toContainText(`Walk ${tag}`)
  await expect(uses.locator('li', { hasText: `Walk ${tag}` })).toContainText('on its stage')
  await expect(uses.locator('li', { hasText: `Talk ${tag}` })).toContainText('speaks')
  // the voice: the form in the Inspector; the voice made there is the character's, and so is a second one (S5: no second select)
  const voices = page.locator('[data-testid="world-inspector"] .voices')
  const form = voices.locator('[aria-label="new voice"]')
  const make = async (vname: string) => {
    await page.locator('[data-testid="world-inspector"] button[title^="New voice"]').click()
    await form.locator('input[aria-label="voice name"]').fill(vname)
    await form.locator('select[aria-label="kokoro voice"]').selectOption('am_adam')
    await form.locator('button[aria-label="create voice"]').click()
    await expect(form).toHaveCount(0)
    await expect(voices.locator('select[aria-label="profile voice"] option:checked')).toContainText(`${vname} · draft`)
  }
  await make(`First ${tag}`)
  await expect(ready.locator('.w-ready-item', { hasText: 'voice' })).toContainText('✓')
  await make(`Second ${tag}`)
  // a use opens its shot in Shots
  await uses.locator('button', { hasText: `Walk ${tag}` }).click()
  await expect(page.locator('[data-testid="clay-layer"]')).toBeVisible()
  await expect.poll(() => new URL(page.url()).hash, { timeout: 10_000 }).toBe(`#clay/shot/${walk.shot_id}/draft`)   // RS4 (D197): the shot on Clay's bench; proto04_UI WF2: its Draft
})

test('the cut from the Flow (D125 SP6): Assemble from the Flow… asks at the Choice and lays the route\'s shots in order, stamped; a newer take marks a lane clip changed and its badge updates it; Assemble again takes the other route; Export for Resolve writes one folder (Episode, B2a)', async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string }
  type JobLite = { id: string; status: string; result: { clip_id?: string } }
  type ShotLite = { versions: { clip_id: string | null }[] }
  const a = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `Gate ${tag}`, text: 'the gate opens' })
  const choice = await api<{ id: string }>('POST', '/story/flow/nodes', { type: 'choice', title: `Stay or go ${tag}` })
  await api('PATCH', `/story/flow/nodes/${choice.id}`, { options: [{ id: 'stay', label: 'Stay', require: null, set: [] }, { id: 'leave', label: 'Leave', require: null, set: [] }] })
  const b = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'dialogue', title: `Talk ${tag}` })
  const c = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `Road ${tag}`, text: 'she walks away' })
  const g = (await api<{ graph: { revision: number; start: string | null; edges: { from: string; port: string; to: string }[] } }>('GET', '/story/flow')).graph
  const start = g.start ?? (await api<{ id: string }>('POST', '/story/flow/nodes', { type: 'start' })).id
  const g2 = (await api<{ graph: { revision: number; edges: { from: string; port: string; to: string }[] } }>('GET', '/story/flow')).graph
  await api('PUT', '/story/flow/graph', { revision: g2.revision, start, edges: [...g2.edges.filter((e) => e.from !== start), { from: start, port: 'out', to: a.id }, { from: a.id, port: 'out', to: choice.id },
    { from: choice.id, port: 'opt:stay', to: b.id }, { from: choice.id, port: 'opt:leave', to: c.id }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const clipFor = async (sid: string, use = false) => {
    const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(sid), width: 832, height: 480, frames: 9, fps: 16, prompt_text: sid }, stage: false,
      origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: sid, version: 'v1', ...(use ? { use: true } : {}) } } })).jobs[0]
    await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
    return (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.clip_id!
  }
  const clipA = await clipFor(a.shot_id), clipB = await clipFor(b.shot_id), clipC = await clipFor(c.shot_id)
  for (const sid of [a.shot_id, b.shot_id, c.shot_id]) {                                                  // D157 (U7b): a cut takes finals — a one-pass shot's clip is its final
    const sh = await api<{ revision: number }>('GET', `/story/shots/${sid}`)
    await api('PATCH', `/story/shots/${sid}`, { revision: sh.revision, versions: [{ id: 'v1', method: 'start_still' }] })
  }
  await api('POST', `/story/shots/${a.shot_id}/versions/v1/finalize`)
  await openShell(page, 'episode')
  // Assemble from the Flow… (the foot): the sheet asks at the Choice; Stay → the gate, then the talk
  await page.locator('[data-testid="episode-layer"] .s-foot button.primary', { hasText: /^Assemble from the Flow/ }).click()
  const sheet = page.locator('.modal.assemble')
  await expect(sheet).toBeVisible()
  await sheet.locator(`select#pick-${choice.id}`).selectOption('stay')
  await expect(sheet.locator('[data-testid="assemble-what"]')).toHaveText(/^2 shots/)
  await expect(sheet.locator('input#assemble-name')).toHaveValue(/ · Stay$/)
  const name = `Cut ${tag} · Stay`
  await sheet.locator('input#assemble-name').fill(name)
  await sheet.locator('button.primary', { hasText: /^Assemble$/ }).click()
  await expect(page.locator('.seq-row.active')).toContainText(name)
  await expect(page.locator('.cut-clip.k-take')).toHaveCount(2)
  type TL = { id: string; name: string; route: Record<string, string> | null; clips: { clip_id: string; shot_id: string | null; shot_version: string | null; node_id: string | null }[] }
  const cut = async () => (await api<{ items: TL[] }>('GET', '/timelines')).items.find((t) => t.name === name)!
  await expect.poll(async () => (await cut())?.clips.length, { timeout: 10_000 }).toBe(2)
  expect((await cut()).clips.map((x) => [x.clip_id, x.shot_id, x.node_id])).toEqual([[clipA, a.shot_id, a.id], [clipB, b.shot_id, b.id]])
  expect((await cut()).route).toEqual({ [choice.id]: 'stay' })
  // a newer take of the talk (used as its clip) marks its strip with a newer output (K8a, D214); the badge updates it
  const clipB2 = await clipFor(b.shot_id, true)
  await expect.poll(async () => (await api<ShotLite>('GET', `/story/shots/${b.shot_id}`)).versions[0].clip_id).toBe(clipB2)
  const badge = page.locator('.cut-clip .seq-changed')
  await expect(badge).toHaveCount(1, { timeout: 15_000 })
  await expect(page.locator('.seq-insp .seq-check li.warn', { hasText: 'has a newer output' })).toHaveCount(1)
  await expect(badge).toContainText('newer draft')
  await badge.click()
  await expect(badge).toHaveCount(0)
  await expect.poll(async () => (await cut()).clips[1].clip_id, { timeout: 10_000 }).toBe(clipB2)
  // Assemble again… (the Inspector) with Leave: the gate, then the road
  await page.locator('.seq-insp button[title^="Assemble again"]').click()
  await expect(sheet.locator('input#assemble-name')).toHaveCount(0)
  await sheet.locator(`select#pick-${choice.id}`).selectOption('leave')
  await sheet.locator('button.primary', { hasText: /^Assemble again$/ }).click()
  await expect.poll(async () => (await cut()).clips.map((x) => x.clip_id), { timeout: 10_000 }).toEqual([clipA, clipC])
  expect((await cut()).route).toEqual({ [choice.id]: 'leave' })
  // Export for Resolve ▶: the road is not final — the checklist asks once; one folder named after the cut
  await page.locator('[data-testid="episode-layer"] .s-foot button.primary', { hasText: /^Export for Resolve/ }).click()
  const dialog = page.locator('.modal.ask')
  await expect(dialog).toContainText(/1 of 2 clips listed/)
  await dialog.locator('button.primary').click()
  await expect(page.locator('.seq-insp .hint', { hasText: 'last:' })).toContainText(`timelines/${(await cut()).id}/cut-`)
  const out = await api<{ path: string; text: string }>('POST', `/timelines/${(await cut()).id}/export`, { format: 'resolve' })
  expect(out.text.split('\n').map((f) => f.split('.').pop()).sort()).toEqual(['edl', 'fcpxml', 'srt', 'txt'])
})

test("the shot's level in place of the recipe graph (K6c, was RC1b): the server's recipe record stays (the Flow cards' stale counts read it), Clay's rail has no Graph; the shot's level says the figure bound on the stage and the clip made, plays the take, and its Scene opens Clay (Story, B2a)", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string }
  type StageLite = { id: string; cameras: { id: string }[] }
  type JobLite = { id: string; status: string }
  const img = await freePicture()
  const mara = await api<{ id: string }>('POST', '/story/profiles', { name: `Gm ${tag}`, cls: 'character', hero_asset_id: img, appearance: 'a courier' })
  const st = await api<StageLite>('POST', '/stages', { name: `Graph ${tag}` })
  const fig = `fig_${tag}`
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [{ id: fig, kind: 'mannequin', preset: 'adult', name: 'Walker', profile_id: mara.id }],
    keyframes: { camera: {}, objects: { [fig]: [{ frame: 0, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] } }, { frame: 24, transform: { pos: [1, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] } }] } } })
  const n = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `Graph ${tag}` })
  await api('PUT', `/story/shots/${n.shot_id}/versions/v1/source`, { stage_id: st.id, camera_id: st.cameras[0].id })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(n.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: 'graph' },
    stage: false, origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: n.shot_id, version: 'v1' } } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  // the server's record, as before
  type G = { route: string; nodes: { id: string; state: string }[]; edges: { from: string; to: string }[] }
  const g = await api<G>('GET', `/story/shots/${n.shot_id}/graph`)
  const state = Object.fromEntries(g.nodes.map((x) => [x.id, x.state]))
  expect([state[`character:${mara.id}`], state[`motion:${fig}`], state['step:clip'], state.take]).toEqual(['done', 'done', 'done', 'done'])
  // Clay's rail: no Graph
  await openShell(page, `clay/shot/${n.shot_id}/draft`)
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')
  await expect(page.locator('.w-rail-btn[data-level="graph"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="animate-graph"]')).toHaveCount(0)
  await expect(page.locator('[data-testid="draft-stack"]')).toBeVisible({ timeout: 30_000 })                // a shot with a clip gets its draft from what it made (K3d) — settled before moving on
  // the shot's level: the figure on its stage, the clip as its output (played), the Scene into Clay
  await openShell(page, `shots/${n.shot_id}/level`)
  const level = page.locator('[data-testid="shot-level"]')
  await expect(level).toHaveAttribute('data-shot', n.shot_id)
  await expect(level.locator('.lv-node[data-part="scene"] [data-line]')).toContainText('1 figure')
  await expect(level.locator('.lv-node[data-part="output"]')).toHaveAttribute('data-state', 'done')
  await expect(level.locator('.lv-node[data-part="output"] [data-line]')).toHaveText('the clip')
  await level.locator('.lv-node[data-part="output"]').click()
  await expect(page.locator('[data-testid="level-inspector"] [data-testid="level-video"]')).toBeVisible()
  await level.locator('.lv-node[data-part="scene"]').dblclick()
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-rail', 'shot')
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'scene')
})

test("the ways into a shot's level (K6c, was RC1c): the Flow Inspector's and the List view row's Open the shot's level; no recipe pane in place of the canvas and none under the board; the clip in its shot's home (Story, B2a)", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string }
  type JobLite = { id: string; status: string; result: { clip_id?: string } }
  const n = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `Rec ${tag}`, x: 4000, y: 4000 })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(n.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: 'recipe' },
    stage: false, origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: n.shot_id, version: 'v1' } } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  const clipId = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.clip_id!
  const clipAsset = (await api<{ asset_id: string }>('GET', `/clips/${clipId}`)).asset_id
  // the Flow's Inspector
  await openShell(page, `shots/${n.shot_id}/flow`)
  await page.locator('.w-rail-btn[data-level="flow"]').click()
  await page.waitForFunction(() => !!(window as unknown as { __loom2Story?: unknown }).__loom2Story)
  type Hook = { loadFlow: () => Promise<void>; selectNode: (id: string) => void }
  await page.evaluate(async (id) => { const h = (window as unknown as { __loom2Story: Hook }).__loom2Story; await h.loadFlow(); h.selectNode(id) }, n.id)   // the Flow loaded first
  await expect(page.locator('.s-insp button[title^="Open its recipe"]')).toHaveCount(0)                    // retired
  await page.locator(`.s-insp button[title^="Open the shot's level"]`).click()
  const level = page.locator('[data-testid="shot-level"]')
  await expect(level).toHaveAttribute('data-shot', n.shot_id)
  await expect(level.locator('.lv-node[data-part="output"]')).toHaveAttribute('data-state', 'done')
  await page.locator('[data-testid="level-bar"] button[aria-label="◂ Up"]').click()
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
  await expect(page.locator('[data-testid="shots-flow-strip"] [data-crumb="0"]')).toBeVisible()                  // the episode's bar: its crumb, the views, Add
  await page.screenshot({ path: 'node_modules/.e2e/k6c-episode.png' })
  // the List view: no recipe under the board; the row's right-click opens the shot's level
  await page.locator('[data-testid="shots-flow-strip"] button', { hasText: 'List' }).click()
  await page.locator(`.shots-board tr.row[data-id="${n.shot_id}"] td.name`).click()
  await expect(page.locator('.shot-recipe')).toHaveCount(0)
  await page.locator(`.shots-board tr.row[data-id="${n.shot_id}"] td.name`).click({ button: 'right' })
  await expect(page.locator('.ctx-menu button.item', { hasText: 'Open its graph' })).toHaveCount(0)
  await page.locator('.ctx-menu button.item', { hasText: "Open the shot's level" }).click()
  await expect(level).toHaveAttribute('data-shot', n.shot_id)
  // the Bin: the clip is in its shot's home (U2e, U8)
  expect((await api<{ path: string }>('GET', `/bin/things/${clipAsset}`)).path).toBe(`shots/${n.shot_id}`)                  // D205: the shot's own home
})

test('a prop held in a hand (D129 · HP1): a prop goes into a figure\'s right hand from its right-click, follows the hand when the pose changes, and is taken out where it stands (Shots, B2a)', async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  type Obj = { id: string; name: string; parent: string | null; parent_joint: string | null; transform: { pos: number[] } }
  type StageLite = { id: string; revision: number; objects: Obj[] }
  const st0 = await api<StageLite>('POST', '/stages', { name: `Held ${tag}` })
  await api('PUT', `/stages/${st0.id}`, { ...st0, objects: [
    { id: 'fig_m', kind: 'mannequin', name: 'Mara', preset: 'adult', transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {} }, colour_id: 1 },
    { id: 'prop_c', kind: 'prop', name: 'Cup', preset: 'block', transform: { pos: [1.5, 0, 0], rot: [0, 0, 0], scale: [0.1, 0.1, 0.1] }, colour_id: 2 }],
    cameras: [{ id: 'cam_1', name: 'Camera 1', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }], active_camera: 'cam_1' })
  await clayOn(page, st0.id, `Held ${tag}`)
  type StageHook = { open: (id: string) => Promise<void>; worldOf: (id: string) => { pos: number[] } | null }
  await expect.poll(async () => page.evaluate(() => !!(window as unknown as { __loom2Stage?: StageHook }).__loom2Stage), { timeout: 30_000 }).toBe(true)
  await page.evaluate(async (id) => { await (window as unknown as { __loom2Stage: StageHook }).__loom2Stage.open(id) }, st0.id)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await section(page, 'scene')
  const cupRow = page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: 'Cup' }) })
  await cupRow.click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Hold in a hand' }).hover()
  await page.locator('.ctx-menu button.item', { hasText: 'Mara · right hand' }).click()
  await expect.poll(async () => { const o = (await api<StageLite>('GET', `/stages/${st0.id}`)).objects.find((x) => x.id === 'prop_c')!; return `${o.parent} ${o.parent_joint}` }, { timeout: 10_000 }).toBe('fig_m r_hand')
  const world = () => page.evaluate(() => (window as unknown as { __loom2Stage: StageHook }).__loom2Stage.worldOf('prop_c'))
  await expect.poll(async () => (await world())!.pos[0], { timeout: 10_000 }).toBeLessThan(0)          // at Mara's right hand (her right is −x), no longer at 1.5
  const low = (await world())!.pos[1]
  await page.locator('.outl-row[data-row="object"]').filter({ has: page.locator('.name', { hasText: 'Mara' }) }).click()
  await page.locator('.sel-editor select').filter({ has: page.locator('option[value="wave"]') }).first().selectOption('wave')
  await expect.poll(async () => (await world())!.pos[1] - low, { timeout: 10_000 }).toBeGreaterThan(0.5)   // up with the waving hand
  await cupRow.click()
  await expect(page.locator('.sel-editor [data-held]')).toContainText("Mara's right hand")
  const at = (await world())!.pos
  await page.locator('.sel-editor [data-held] button', { hasText: 'Take it out of the hand' }).click()            // the Inspector's (also under Hold in a hand ▸)
  await expect.poll(async () => (await api<StageLite>('GET', `/stages/${st0.id}`)).objects.find((x) => x.id === 'prop_c')!.parent_joint, { timeout: 10_000 }).toBeNull()
  const out = (await api<StageLite>('GET', `/stages/${st0.id}`)).objects.find((x) => x.id === 'prop_c')!.transform.pos
  out.forEach((v, i) => expect(Math.abs(v - at[i])).toBeLessThan(0.01))                                 // where it was in the hand
  // proto01_UIcast CB4: any object as a parent — the Cup picks Mara and stays where it stands, then moves with her
  await page.locator('.sel-editor select').filter({ has: page.locator('option[value="fig_m"]') }).first().selectOption('fig_m')
  await expect.poll(async () => (await api<StageLite>('GET', `/stages/${st0.id}`)).objects.find((x) => x.id === 'prop_c')!.parent, { timeout: 10_000 }).toBe('fig_m')
  const kept = (await world())!.pos
  kept.forEach((v, i) => expect(Math.abs(v - out[i])).toBeLessThan(0.01))                                // no jump
  const doc = await api<StageLite & Record<string, unknown>>('GET', `/stages/${st0.id}`)
  await api('PUT', `/stages/${st0.id}`, { ...doc, objects: doc.objects.map((o) => (o.id === 'fig_m' ? { ...o, transform: { ...o.transform, pos: [2, 0, 0] } } : o)) })
  await page.evaluate(async (id) => { await (window as unknown as { __loom2Stage: StageHook }).__loom2Stage.open(id) }, st0.id)
  await expect.poll(async () => (await world())!.pos[0] - kept[0], { timeout: 10_000 }).toBeGreaterThan(1.9)   // two metres with Mara
})

test('World in the new shell (U3a, D157 · proto01_UI2 03): a character\'s header, readiness and one bin with its roles; a reference made the hero from the Inspector', async ({ page }) => {
  const tag = Date.now().toString(36)
  const imgs = (await sketchPics(2))
  const name = `Wren ${tag}`
  type ProfileLite = { id: string; versions: { id: string; hero_asset_id: string | null }[] }
  const prof = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: imgs[0].id })
  await api('POST', `/story/profiles/${prof.id}/versions/v1/add`, { asset_ids: [imgs[1].id], role: 'reference' })
  await page.goto(`${appUrl()}#world/character/${prof.id}/v1`)
  const head = page.locator('[data-testid="world-header"]')
  await expect(head).toContainText(name)
  await expect(page.locator('[data-testid="world-readiness"]')).toContainText('✓ hero')
  await expect(page.locator('[data-testid="world-readiness"]')).toContainText('references 2')
  await expect(page.locator('[data-testid="world-readiness"]')).toContainText('to go')                      // no A-pose, no body yet
  const tile = (id: string) => page.locator(`.w-tile[data-id="${id}"]`)
  await expect(tile(imgs[0].id).locator('.w-badge')).toHaveText('★')
  await expect(tile(imgs[1].id).locator('.w-badge')).toHaveText('ref')
  await tile(imgs[1].id).click()
  await page.locator('[data-testid="world-inspector"] button', { hasText: 'Make it the hero' }).click()
  await expect.poll(async () => (await api<ProfileLite>('GET', `/story/profiles/${prof.id}`)).versions[0].hero_asset_id).toBe(imgs[1].id)
  await expect(tile(imgs[1].id).locator('.w-badge')).toHaveText('★')
  await page.locator('.w-chips button', { hasText: 'references' }).click()
  await expect(page.locator('.w-tile')).toHaveCount(2)                                                  // the hero is a reference too
  expect(new URL(page.url()).hash).toBe(`#world/character/${prof.id}/v1`)
})

test('World\'s Make (U3b, D157 · proto01_UI2 03 §3): the panel is the entity\'s own — seeded with it, a framing, words for this picture; Give a look lands the pictures as its candidates in its bin', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const name = `Odile ${tag}`
  type ProfileLite = { id: string; versions: { id: string; candidates_group_id: string | null }[] }
  const prof = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'character', appearance: 'a tall woman in her sixties, silver hair in a bun' })
  await page.goto(`${appUrl()}#world/character/${prof.id}/v1`)
  const make = page.locator('[data-testid="world-make"]')
  await expect(make).toBeVisible()
  const caps = await api<{ models: Record<string, { label: string; recipes?: { t2i?: unknown } }> }>('GET', '/capabilities')
  const present = (await api<{ items: { id: string; health: string }[] }>('GET', '/models')).items.find((m) => m.health !== 'missing' && caps.models[m.id]?.recipes?.t2i)!
  const label = caps.models[present.id].label
  await make.locator('#gen-sec-model .model-card').filter({ has: page.locator('span', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) }).click()   // a model the fixture has weights for (the column's Model section, 2026-10-29)
  await expect(make.locator('#gen-sec-model summary', { hasText: 'Sampling' })).toBeVisible()             // its sampling, LoRAs and advanced settings
  await make.locator('#gen-sec-model details.advanced').first().evaluate((d) => { (d as HTMLDetailsElement).open = true })   // K1f: the labels and their ? are T2I's declarations
  await expect(make.locator('[data-decl-label="t2i.steps"] [data-help]')).toHaveAttribute('title', /Blank: the model's preset/)
  await expect(make.locator('[data-decl-label="t2i.cfg"]')).toHaveText(/^CFG/)
  await make.locator('#gen-sec-model').screenshot({ path: 'node_modules/.e2e/k1f-make-sampling.png' })
  // the Prompt's JSON (FLUX.2's JSON prompt): the entity's sheet written in; back in Tree the entity is the subject again
  await make.locator('#gen-sec-prompt .segmented button', { hasText: 'JSON' }).click()
  await expect(make.locator('textarea[aria-label="prompt JSON"]')).toHaveValue(/silver hair in a bun/)
  await make.locator('#gen-sec-prompt .segmented button', { hasText: 'Tree' }).click()
  // D162: the framing row — a chip fills the framing words and queues nothing; the A-pose makes the run an A-pose; words of the author's own
  const framing = make.locator('textarea[aria-label="framing words"]')
  const jobsNow = await jobsNaming(prof.id)
  await make.locator('.w-framing button', { hasText: 'A-pose front' }).click()
  await expect(framing).toHaveValue(/neutral A-pose/)
  await expect(make.locator('.w-framing button', { hasText: 'A-pose front' })).toHaveAttribute('aria-pressed', 'true')
  await expect(make.locator('.w-foot button.primary')).toContainText(`Make ${name}'s A-pose front ▶`)
  expect(await jobsNaming(prof.id)).toBe(jobsNow)                     // nothing queued by the chip
  await framing.fill('three-quarter view from below')                                                     // D169: its words edited, the A-pose stays on
  await expect(make.locator('.w-framing button', { hasText: 'A-pose front' })).toHaveAttribute('aria-pressed', 'true')
  await expect(make.locator('.w-foot button.primary')).toContainText(`Make ${name}'s A-pose front ▶`)
  await make.locator('.w-framing button', { hasText: 'A-pose front' }).click()                            // a second click turns it off
  await expect(make.locator('.w-framing button[aria-pressed="true"]')).toHaveCount(0)                      // the author's own framing
  await expect(framing).toHaveValue('three-quarter view from below')
  await expect(make.locator('.w-foot button.primary')).toContainText(`Give ${name} a look`)
  await make.locator('button', { hasText: 'full body' }).click()
  await expect(framing).toHaveValue('full body, head to feet in frame')
  await make.locator('textarea[aria-label="this picture only"]').fill('a grey wool coat, wind in her hair')
  while ((await make.locator('#gen-sec-size b[aria-label="count"]').innerText()) !== '1') await make.locator('#gen-sec-size button[aria-label="fewer"]').click()
  const before = await jobsNaming(prof.id)
  await make.locator('.w-foot button.primary', { hasText: `Give ${name} a look` }).click()
  await expect.poll(async () => (await api<{ items: { status: string; origin: { surface: string; ref: string } | null }[] }>('GET', '/jobs')).items.filter((j) => j.origin?.surface === 'cast' && j.origin.ref === prof.id && j.status === 'done').length, { timeout: 60_000 }).toBe(1)
  expect(await jobsNaming(prof.id)).toBe(before + 1)
  await expect(page.locator('.w-tile')).toHaveCount(1)                                                    // in its bin, as a candidate
  await page.locator('.w-chips button', { hasText: 'candidates' }).click()
  await expect(page.locator('.w-tile')).toHaveCount(1)
  const job = (await api<{ items: { origin: { surface: string; ref: string } | null; recipe: { prompt_json?: unknown; prompt_text?: string } }[] }>('GET', '/jobs')).items.find((j) => j.origin?.surface === 'cast' && j.origin.ref === prof.id)!
  expect(JSON.stringify(job.recipe)).toContain('a grey wool coat, wind in her hair')                     // this picture's words went in
  // D162: with A-pose front on, the run is the A-pose's make: its picture lands in Build's candidates, nothing picked
  await page.locator('.w-chips button', { hasText: 'all' }).click()
  await make.locator('.w-framing button', { hasText: 'A-pose front' }).click()
  await make.locator('.w-foot button.primary', { hasText: `Make ${name}'s A-pose front` }).click()
  await expect.poll(async () => (await api<{ items: { status: string; origin: { surface: string; ref: string } | null }[] }>('GET', '/jobs')).items.filter((j) => j.origin?.surface === 'anim_ref' && j.origin.ref === prof.id && j.status === 'done').length, { timeout: 60_000 }).toBe(1)
  await expect(page.locator('[data-testid="world-refs"] [data-testid="anim-ref-candidates"] .anim-ref-cand')).toHaveCount(1)   // C0: Make's A-pose section
  expect((await api<{ versions: { anim_ref_asset_id: string | null }[] }>('GET', `/story/profiles/${prof.id}`)).versions[0].anim_ref_asset_id).toBeNull()
})

test('World\'s Edit (U3c, D157 · proto01_UI2 03 §4): the selected creation opens in the editor inside World; Save as a reference puts the edited picture into the bin', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const img = (await sketchPics(1))[0]
  type ProfileLite = { id: string }
  type BinLite = { items: { asset: { id: string }; roles: string[] }[] }
  const prof = await api<ProfileLite>('POST', '/story/profiles', { name: `Pell ${tag}`, cls: 'character', hero_asset_id: img.id })
  await page.goto(`${appUrl({ renderer: 'webgl' })}#world/character/${prof.id}/v1`)
  await page.locator(`.w-tile[data-id="${img.id}"]`).click()
  await page.locator('[data-testid="world-inspector"]').getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.locator('[data-testid="world-edit"]')).toBeVisible()
  type Ed = { getState: () => { doc: { id: string } | null; addLayer: (k: string, extra?: Record<string, unknown>) => unknown } }
  await page.waitForFunction(() => !!(window as unknown as { __loom2Editor?: Ed }).__loom2Editor?.getState().doc, null, { timeout: 30_000 })
  await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().addLayer('adjustment', { type: 'invert', params: {}, opacity: 0.4 }))   // an edit
  await page.locator('[data-testid="world-edit"] button', { hasText: 'Save as a reference' }).click()
  const bin = () => api<BinLite>('GET', `/story/profiles/${prof.id}/versions/v1/bin`)
  await expect.poll(async () => (await bin()).items.filter((x) => x.roles.includes('reference')).length, { timeout: 30_000 }).toBe(1)
  const made = (await bin()).items.find((x) => x.roles.includes('reference'))!.asset.id
  expect(made).not.toBe(img.id)
  await page.locator('.w-mode button', { hasText: 'Make' }).click()
  await expect(page.locator(`.w-tile[data-id="${made}"] .w-badge`)).toHaveText('ref')
  expect(new URL(page.url()).hash).toBe(`#world/character/${prof.id}/v1`)                             // World all along
})

test('World\'s Look and Sketches (U3d, D157 · proto01_UI2 03 §6–7): the Look keeps the project\'s sample scene; a sketch made with the whole column lands in Sketches and becomes a draft character\'s hero', async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  await page.goto(`${appUrl()}#world/look`)
  const look = page.locator('[data-testid="world-look"]')
  await expect(look).toBeVisible()
  await look.locator('textarea[aria-label="sample scene"]').fill(`a ferry at the pier ${tag}`)
  await expect.poll(async () => (await api<{ sample_scene: string }>('GET', '/story/world')).sample_scene, { timeout: 10_000 }).toBe(`a ferry at the pier ${tag}`)
  // Sketches: the whole column, a model the fixture has, one picture
  await page.locator('.w-rail-btn[aria-label="Sketches"]').click()
  await expect(page.locator('[data-testid="world-sketches"]')).toBeVisible()
  const caps = await api<{ models: Record<string, { recipes?: { t2i?: unknown } }> }>('GET', '/capabilities')
  const present = (await api<{ items: { id: string; health: string }[] }>('GET', '/models')).items.find((m) => m.health !== 'missing' && caps.models[m.id]?.recipes?.t2i)!
  type Gen = { getState: () => { set: (p: Record<string, unknown>) => void } }
  await page.evaluate(([m, t]) => (window as unknown as { __loom2Generate: Gen }).__loom2Generate.getState().set({ model_id: m, count: 1, prompt_mode: 'text', text: `an old lighthouse keeper ${t}` }), [present.id, tag])
  await page.locator('[data-testid="world-sketches"] button', { hasText: /^Make 1 sketch/ }).click()
  const made = async () => (await api<{ items: { status: string; origin: { surface: string } | null; result: { asset_ids?: string[] } }[] }>('GET', '/jobs')).items.find((j) => j.origin?.surface === 'sketch' && j.status === 'done')?.result.asset_ids?.[0]
  await expect.poll(made, { timeout: 60_000 }).toBeTruthy()
  const sketch = await made(), tile = page.locator(`.w-tile[data-id="${sketch}"]`)                    // its own: an earlier scenario's sketch stands first until this one's lands
  await tile.click()
  await page.locator('[data-testid="world-sketch-inspector"] button', { hasText: 'Make a character from it…' }).click()
  await page.locator('.modal.ask input').fill(`Keeper ${tag}`)
  await page.locator('.modal.ask button.primary').click()
  await expect(page.locator('[data-testid="world-header"]')).toContainText(`Keeper ${tag}`)
  await expect(page.locator(`.w-tile[data-id="${sketch}"] .w-badge`)).toHaveText('★')                 // the sketch is its hero
})

test('World\'s Look words and the ideas brought in (U3e, D157 · G3, G4): a Library art style joins a style\'s words; an idea of the old board becomes a draft character with its pictures', async ({ page }) => {
  const tag = Date.now().toString(36)
  const imgs = [{ id: await freePicture() }, { id: await freePicture() }]
  type WorldLite = { revision: number; styles: { id: string; name: string; fragment: string }[] }
  const w0 = await api<WorldLite>('GET', '/story/world')
  const sid = `sty_${tag}`
  await api('PUT', '/story/world', { revision: w0.revision, styles: [...w0.styles, { id: sid, name: `Grey ${tag}`, fragment: 'soft grey light' }] })
  const idea = await api<{ id: string }>('POST', '/story/ideas', { cls: 'character', asset_id: imgs[0].id })
  await api('POST', `/story/ideas/${idea.id}/variants`, { asset_id: imgs[1].id })
  await page.goto(`${appUrl()}#world/look`)
  await page.locator(`.style-grid .style-tile[data-id="${sid}"]`).click()
  const words = page.locator('[data-testid="world-look-words"]')
  await expect(words).toBeVisible()
  const preset = words.locator('.w-chips button').first()
  const text = (await preset.getAttribute('title'))!
  await preset.click()
  await expect.poll(async () => (await api<WorldLite>('GET', '/story/world')).styles.find((s) => s.id === sid)?.fragment, { timeout: 10_000 }).toBe(`soft grey light, ${text}`)
  await page.locator('.w-rail-btn[aria-label="Sketches"]').click()
  await page.locator('.w-bin-head button', { hasText: 'Bring the ideas in' }).click()
  await page.locator('.modal.ask button.primary').click()
  await expect.poll(async () => (await api<{ kept: { profile_id: string }[] }>('GET', `/story/ideas/${idea.id}`)).kept.length, { timeout: 15_000 }).toBe(1)
  const pid = (await api<{ kept: { profile_id: string }[] }>('GET', `/story/ideas/${idea.id}`)).kept[0].profile_id
  const roles = async () => (await api<{ items: { roles: string[] }[] }>('GET', `/story/profiles/${pid}/versions/v1/bin`)).items.map((x) => x.roles[0]).sort()
  await expect.poll(roles, { timeout: 10_000 }).toEqual(['candidate', 'hero'])                          // the fold keeps the idea first, then adds its candidates
})

test('Shots in the new shell (U4a–d, D157 · proto01_UI2 04 §2–3, §6–7): the storyboard, the header, Clay on the shot\'s stage through its camera; the Flow\'s double-click, New shot in the same scene, the header\'s New scene, range and words', async ({ page }) => {
  test.setTimeout(150_000)                                                                                 // RS4–RS5 made it longer: it walks Shots, Clay's three modes and back
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string | null }
  type ShotLite = { id: string; owner_node: string | null; versions: { stage_id: string | null; camera_id: string | null }[] }
  const a = await api<NodeLite>('POST', '/story/flow/shots', { title: `Quay ${tag}`, scene: 'new' })
  const b = await api<NodeLite>('POST', '/story/flow/shots', { title: `Pier ${tag}`, after: a.id, scene: 'same' })
  await page.goto(`${appUrl()}#shots/${a.shot_id}/performance`)                                           // RS4 (D197); proto04_UI WF2: an old Performance link opens Clay's Draft
  const bench = page.locator('[data-testid="clay-shot-header"]')
  await expect(bench).toContainText(`Quay ${tag}`)
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')
  await expect(page.locator('[data-testid="draft-none"]')).toBeVisible()                                    // no draft yet: the starter tiles
  const railShot = (id: string) => page.locator(`.c-rail-shot[data-id="${id}"]`)                          // RS4 (Q4): the shot rail
  await expect(railShot(a.shot_id!)).toHaveClass(/active/)
  await railShot(b.shot_id!).click()                                                                        // a shot on the rail opens in the mode last used
  await expect(bench).toContainText(`Pier ${tag}`)
  await expect.poll(() => new URL(page.url()).hash).toBe(`#clay/shot/${b.shot_id}/draft`)
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
  const head = page.locator('[data-testid="shots-header"]')
  await expect(head).toContainText(`Pier ${tag}`)
  await expect(page.locator('[data-testid="shots-scene"]')).toContainText(`Pier ${tag}`)                    // RS5: the ledger says the shot's own scene (RS3: another angle's copy, named after it) and the camera
  await expect(page.locator('[data-testid="shots-scene"]')).toContainText('Camera 1')
  await expect(page.locator('[data-testid="shots-scene"] button')).toHaveCount(0)                              // nothing to set in Shots
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
  await page.locator(`.react-flow__node[data-id="${a.id}"]`).dblclick()                                    // K6a: a Shot node's double-click opens its level …
  await expect(page.locator('[data-testid="shot-level"]')).toHaveAttribute('data-shot', a.shot_id!)
  await page.locator('.lv-node[data-part="scene"]').dblclick()                                               // … whose Scene opens it in Clay (C0: Clay's layer)
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-rail', 'shot')
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'scene')
  await expect(bench).toContainText(`Quay ${tag}`)
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()                                    // RS4: Shots shows the shot open on the bench
  await expect(head).toContainText(`Quay ${tag}`)
  await page.locator('.s-new button', { hasText: 'New shot' }).click()
  await page.locator('.ctx-menu button', { hasText: /^A shot from another camera/ }).click()                            // RS3 (D197 Q2): a copy of the scene
  await page.locator('.modal.ask input').fill('Close on her'); await page.locator('.modal.ask button.primary').click()   // C4 (P12): a shot is named as it is made
  const shots = async () => (await api<{ items: ShotLite[] }>('GET', '/story/shots')).items
  const stage = (await shots()).find((s) => s.id === a.shot_id)!.versions[0].stage_id
  const known = new Set([a.shot_id, b.shot_id])
  await expect.poll(async () => (await shots()).filter((s) => !known.has(s.id) && s.owner_node && s.versions[0].stage_id).length, { timeout: 10_000 }).toBeGreaterThan(0)   // the shot is there a moment before its scene
  const stages = (await shots()).map((s) => s.versions[0].stage_id).filter(Boolean)
  expect(new Set(stages).size).toBe(stages.length)                  // every shot its own scene
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-rail', 'shot')            // C0 (D181): a new shot opens its scene in Clay
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()                                    // back in Shots the new shot is the open one
  await expect(page.locator('.s-card.active')).not.toHaveAttribute('data-id', a.shot_id!)
  // U4c (04 §2.1): the header's scene menu gives the open shot a scene of its own; its range on the scene's timeline
  const c = (await shots()).find((s) => (s as ShotLite & { name: string }).name === 'Close on her')!
  expect(c.versions[0].stage_id).not.toBe(stage)                                                          // another angle: its own copy
  await expect(page.locator('.s-card.active')).toHaveAttribute('data-id', c.id)
  const was = c.versions[0].stage_id
  await page.locator('[data-testid="shots-header"] button', { hasText: 'Open in Clay' }).click()              // RS5: the scene started again on Clay's bench (the shot ▾)
  await expect(page.locator('[data-testid="clay-shot-header"]')).toContainText('Close on her')
  await page.locator('[data-testid="clay-shot-header"] .w-head-row').first().locator('button').first().click()
  await page.locator('.ctx-menu .item.sub', { hasText: 'Start the scene again' }).hover()
  await page.locator('.ctx-menu button', { hasText: /^An empty scene/ }).click()
  await expect.poll(async () => (await shots()).find((s) => s.id === c.id)!.versions[0].stage_id, { timeout: 10_000 }).not.toBe(was)
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
  await expect(page.locator('[data-testid="shots-range"] input')).toHaveCount(0)                            // RS3 (Q2b): the scene's frames, said
  await expect(page.locator('[data-testid="shots-range"]')).toContainText('frames 0–')
  // U4d (G13, 04 §6) → RS5: this shot's own words, kept with its version, are a part of what its pictures are told — in Clay's Draft (D263:
  // Process retired), where the models read them
  await toLevel(page, 'draft')
  await expect(page.locator('[data-testid="properties"][data-place="clay.draft"]')).toBeVisible()
  await propsTab(page, 'shot')                                                                               // K9b (D217): the words are Properties' Shot tab
  await page.locator('[data-testid="shots-words"] button', { hasText: 'Show the words' }).click()
  const mine = page.locator(`textarea[aria-label="this shot's words"]`)
  await mine.fill('rain on the planks'); await mine.blur()
  await expect.poll(async () => (await api<{ items: (ShotLite & { versions: { words: string }[] })[] }>('GET', '/story/shots')).items.find((s) => s.id === c.id)!.versions[0].words, { timeout: 10_000 }).toBe('rain on the planks')
  await expect(page.locator('.s-parts li[data-part="shot"]')).toContainText('rain on the planks')
  await page.locator('[data-testid="shots-words"] .w-chips button', { hasText: 'the plate' }).click()
  await expect(page.locator('.s-parts li[data-part="shot"]')).toContainText('rain on the planks')            // the plate is told it too (no cast, no action)
  // U5d (F39, 04 §2.1 · §3.2): a line longer than the shot — the header says so and extends the range only when asked; the line on Clay's track
  const nodeId = (await shots()).find((s) => s.id === c.id)!.owner_node!
  const line = 'Do you know whose seal this is, and why it was pressed in green wax on a ferry ticket?'
  const nodeRev = (await api<{ nodes: { id: string; revision: number }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === nodeId)!.revision
  await api('PATCH', `/story/flow/nodes/${nodeId}`, { revision: nodeRev, lines: [{ speaker: null, text: line, audio_asset_id: null, audio_text: null }] })
  await page.evaluate(() => (window as unknown as { __loom2Story: { loadFlow: () => Promise<void> } }).__loom2Story.loadFlow())
  const outlast = page.locator('[data-testid="shots-outlast"]')
  const sc = (await shots()).find((s) => s.id === c.id)!.versions[0].stage_id!                              // RS3 (Q2b): the scene's range is the shot's — 2 s of it
  const sdoc = await api<Record<string, unknown>>('GET', `/stages/${sc}`)
  await api('PUT', `/stages/${sc}`, { ...sdoc, range: { start: 0, end: 47 } })
  await page.goto(`${appUrl()}#shots/${c.id}/flow`); await page.reload()                                    // the scene changed under the page: read it again
  await expect(page.locator('[data-testid="shots-header"]')).toBeVisible()
  await expect(outlast).toContainText('the lines run')                                                       // RS5: the ledger says so …
  await expect(outlast).toContainText('the shot 2.0 s')
  await expect(outlast.locator('button')).toHaveCount(0)
  await toLevel(page, 'clay')                                                                                // … and Clay extends it (Open in Clay ▸)
  await propsTab(page, 'shot')                                                                               // K9b: the shot's length and the lines' check are its Shot tab
  await page.locator('[data-testid="clay-outlast"] button', { hasText: 'Extend to the lines' }).click()
  const words = line.split(/\s+/).length
  await expect.poll(async () => (await api<{ range: { end: number } }>('GET', `/stages/${sc}`)).range.end, { timeout: 10_000 })   // RS3: the scene's range runs to the line's end
    .toBe(Math.round((words / 2.6) * 24) - 1)                                                              // the unvoiced line timed by its words, from frame 0
  await expect(page.locator('[data-testid="clay-outlast"]')).toHaveCount(0)
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
  await expect(outlast).toHaveCount(0)
  await toLevel(page, 'clay')                                                                               // C0 (D181): the line on the scene's track, in Clay's layer
  await expect(page.locator('.tl-bar.line')).toContainText('narrator: Do you know whose seal')
  // RS4b (D197 Q19): the line's editor in the Inspector — a click on its bar; its pace kept on the record; a line added from the track's right-click
  await page.locator('.tl-bar.line').first().click()
  const ed = page.locator('[data-testid="line-editor"]')
  await expect(ed).toBeVisible()
  await expect(ed.locator(`textarea[aria-label="the line's words"]`)).toHaveValue(line)
  await ed.locator(`input[aria-label="the line's pace"]`).fill('1.25'); await ed.locator(`input[aria-label="the line's pace"]`).press('Enter')
  const nodeOf = async () => (await api<{ nodes: { id: string; lines: { text: string; speed: number | null }[] }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === (c as ShotLite).owner_node)!
  await expect.poll(async () => (await nodeOf()).lines[0].speed, { timeout: 10_000 }).toBe(1.25)
  await page.locator('.tl-row[data-row="lines"] .tl-track').click({ button: 'right', position: { x: 4, y: 6 } })
  await page.locator('.ctx-menu button', { hasText: 'Add a line' }).click()
  await expect.poll(async () => (await nodeOf()).lines.length, { timeout: 10_000 }).toBe(2)
  await expect(ed).toHaveAttribute('data-line', '1')                                                          // the new line, picked
  await expect(page.locator('.outl-row[data-row="camera"] [data-shot-camera]')).toHaveCount(1)               // the shot's camera, said on its row
})

test('the animation editor (U5c, D157 G8 G9 · proto01_UI2 04 §3.2): a clip block looped from its right-click and moved by a drag (the range as it was), saved as an animation under Mine and into the library, then baked to keys (Shots, B2a)', async ({ page }) => {
  test.setTimeout(90_000)
  await clayShot(page, 'Editor test')
  const dialog = page.locator('.modal.ask')
  const who = await addCharacter(page)
  await section(page, 'motion')
  const lib = page.locator('.motion-lib')
  await lib.locator('.motion-file-head', { hasText: 'test_rig' }).click()
  await lib.locator('.motion-clip', { hasText: 'Walk_RM' }).click()
  await lib.locator('button', { hasText: new RegExp(`^Apply to ${who.name}`) }).click()
  type Block = { id: string; start: number; loops: number; length: number }
  type Doc = { name: string; range: { start: number; end: number }; tracks: Record<string, Block[]>; keyframes: { objects: Record<string, unknown[]> } }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Editor test')!
  const block = async () => Object.values((await doc()).tracks ?? {})[0]?.[0] ?? null
  await expect.poll(async () => (await block())?.length ?? 0, { timeout: 15_000 }).toBe(25)
  const range = (await doc()).range
  const bar = page.locator('.tl-bar.block')
  await bar.click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Loops' }).hover()
  await page.locator('.ctx-menu button', { hasText: /^✓?2×$/ }).click()
  await expect.poll(async () => (await block())?.loops, { timeout: 15_000 }).toBe(2)
  expect((await block())!.length).toBeGreaterThan(25)                                            // re-flowed: two loops of the clip
  const box = (await bar.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 8 }); await page.mouse.up()
  await expect.poll(async () => (await block())?.start ?? 0, { timeout: 15_000 }).toBeGreaterThan(0)   // moved along the track
  expect((await doc()).range).toEqual(range)                                                     // F37: the range never moves by itself
  await bar.click({ button: 'right' })
  await page.locator('.ctx-menu button', { hasText: 'Save as animation…' }).click()
  await dialog.locator('input').fill('Walk twice')
  await dialog.locator('button.primary').click()
  type Anim = { id: string; name: string; frames: number }
  await expect.poll(async () => (await api<{ items: Anim[] }>('GET', '/stages/animations')).items.map((x) => x.name), { timeout: 10_000 }).toEqual(['Walk twice'])
  await lib.locator('.segmented button', { hasText: 'Mine' }).click()
  const mine = lib.locator('.motion-clip.mine', { hasText: 'Walk twice' })
  await expect(mine).toBeVisible()
  await mine.locator('button', { hasText: 'To my library' }).click()
  await expect.poll(async () => (await api<{ library: Anim[] }>('GET', '/stages/animations')).library.map((x) => x.name), { timeout: 10_000 }).toEqual(['Walk twice'])
  await bar.click({ button: 'right' })
  await page.locator('.ctx-menu button', { hasText: 'Bake to keys' }).click()
  await expect.poll(async () => Object.keys((await doc()).tracks ?? {}).length, { timeout: 15_000 }).toBe(0)
  expect(Object.values((await doc()).keyframes.objects)[0].length).toBeGreaterThan(1)          // its frames are the figure's keys now
  expect((await doc()).range).toEqual(range)
})

test('World\'s owed parts (U3f, D157 · proto01_UI2 03 §2, §5, §8): a character\'s voice in the header, its facts in the Inspector (used in shots, versions), Open in Clay ▸ — its bench in the Library (C0, D181)', async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  type ProfileLite = { id: string }
  const prof = await api<ProfileLite>('POST', '/story/profiles', { name: `Maren ${tag}`, cls: 'character', appearance: 'a lighthouse keeper in a yellow oilskin' })
  await page.goto(`${appUrl()}#world/character/${prof.id}/v1`)
  const head = page.locator('[data-testid="world-header"]')
  await expect(head.locator('select')).toHaveCount(0)                                                        // the header: the entity and its version (2026-10-29)
  await expect(page.locator('[data-testid="world-inspector"] select[aria-label="profile voice"]')).toBeVisible()   // the voice, in the Inspector
  const insp = page.locator('[data-testid="world-inspector"]')
  await expect(insp.locator('[data-testid="world-uses"]')).toContainText('none yet')
  await expect(insp).toContainText('v1')
  await expect(insp.locator('button', { hasText: `Delete Maren ${tag}…` })).toBeVisible()
  await expect(head.locator('button', { hasText: 'Open in Clay' })).toHaveCount(0)                       // RS1 (D197): one home — no jump to another layer
  await page.locator('.w-mode button[data-mode="clay"]').click()                                         // Clay, the third mode
  await expect(page.locator('[data-testid="world-clay-builder"]')).toBeVisible()
  await expect(page.locator('[data-testid="world-clay"] canvas').first()).toBeVisible({ timeout: 20_000 })
  expect(new URL(page.url()).hash).toMatch(/^#world\/character\/.+\/clay$/)                              // the bench is World's
  type StageLite = { purpose: string; bound: { profile_id: string } | null }
  await expect.poll(async () => (await api<{ items: StageLite[] }>('GET', '/stages?purpose=bench')).items.some((s) => s.bound?.profile_id === prof.id), { timeout: 10_000 }).toBe(true)
  await page.locator('.w-mode button', { hasText: 'Make' }).click()                                      // RS1: back to Make, the same layer
  await expect(page.locator('[data-testid="world-make"]')).toBeVisible()
})

test('Draft and Post from Clay\'s shot bench (U6b–c → RS4, D197 · proto02 01 §5 → D263): the open shot\'s modes under its header — Scene · Draft (Process retired), no stage picker, no For chip; Post ▸ and back to the Draft; an old link to Clay\'s Final lands in Post', async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Lantern ${tag}`, scene: 'new' })
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
  const clay = page.locator('[data-testid="clay-layer"]')
  await expect(clay).toHaveAttribute('data-mode', 'draft')
  await expect(page.locator('[data-testid="clay-shot-header"]')).toContainText(`Lantern ${tag}`)                 // the header names the shot
  await expect(page.locator('[data-testid="clay-shot-header"] .w-head-row').first().locator('button')).toHaveCount(1)   // PO1c (D205): the shot ▾, no version picker
  await expect(page.locator('[data-testid="clay-shot"] .stage-picker')).toHaveCount(0)                           // PG17: no stage picker under the header
  await expect(page.locator('[data-testid="clay-shot"] .for-chip')).toHaveCount(0)
  await expect(page.locator('[data-testid="clay-shot-modes"] button')).toHaveCount(3)                         // WF8: Scene · Draft · Post, the shot's rooms
  await page.locator('[data-testid="clay-shot-modes"] button[data-mode="scene"]').click()                       // the scene, and back
  await expect(clay).toHaveAttribute('data-mode', 'scene')
  await expect(page.locator('[data-testid="clay-scene"] canvas').first()).toBeVisible({ timeout: 20_000 })
  await page.locator('[data-testid="clay-shot-modes"] button[data-mode="draft"]').click()
  await expect(clay).toHaveAttribute('data-mode', 'draft')
  await page.locator('[data-testid="clay-shot-modes"] button[data-mode="post"]').click()   // JF6 (J28, RQ2): the header's, the one way on
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()
  await expect(page.locator('nav.tabs button.tab.active')).toHaveAttribute('data-layer', 'post')
  await expect(page.locator('[data-testid="post-header"]')).toContainText(`Lantern ${tag}`)
  await expect(page.locator('[data-testid="post-shot"] .s-foot button', { hasText: 'Mark the shot final ✓' })).toBeVisible()
  await expect.poll(() => new URL(page.url()).hash).toBe(`#post/${a.shot_id}`)
  await page.locator('[data-testid="post-header"] button[data-mode="draft"]').click()                     // and back to the shot's Draft
  await expect(clay).toHaveAttribute('data-mode', 'draft')
  await openShell(page, `clay/shot/${a.shot_id}/final`)                                                        // an old link to Clay's Final lands in Post
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()
  await expect.poll(() => new URL(page.url()).hash).toBe(`#post/${a.shot_id}`)
})

test("Draft on Clay's shot bench (K3b, D210/D211 · proto03 13): the version's draft graph — made from the bench, its nodes in the stack and the node editor with their states and the run's cost, one pick for both; Render the stale ▶ lands the takes and the viewer shows them", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Draft ${tag}`, scene: 'new' })
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
  const clay = page.locator('[data-testid="clay-layer"]')
  await expect(clay).toHaveAttribute('data-mode', 'draft')
  await expect(page.locator('[data-testid="clay-shot-modes"] button[data-mode="draft"]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('[data-testid="draft-none"] [data-starter="empty"] .d-starter-go').click()
  await expect(page.locator('[data-testid="draft-empty-graph"]')).toBeVisible()
  const shot = (await api<{ items: { id: string; versions: { draft_graph_id: string | null }[] }[] }>('GET', '/story/shots')).items.find((x) => x.id === a.shot_id)!
  const gid = shot.versions[0].draft_graph_id!
  const g = await api<{ name: string; revision: number }>('GET', `/graphs/${gid}`)
  expect(g.name).toBe(`Draft ${tag} · draft`)
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('PUT', `/graphs/${gid}`, { base: g.revision, graph: { ...g, nodes: [
    { id: 'still', kind: 'picture_asset', props: { asset_id: pic } },
    { id: 'clip', kind: 'picture_to_clip', label: 'The move', props: { model_id: caps.defaults.i2v, width: 832, height: 480, frames: 9, fps: 16, prompt_text: `drift ${tag}` }, inputs: { start: { node: 'still', out: 'out' } } },
  ] } })
  const stack = page.locator('[data-testid="draft-stack"]')
  await expect(stack.locator('.d-item')).toHaveCount(2)                                                       // graph.updated: the stack follows the edit
  await expect(stack.locator('.d-item').first()).toHaveAttribute('data-id', 'clip')                          // bottom to top: the draft's end on top
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'owed')
  await expect(stack.locator('.d-item[data-id="clip"] .d-cost')).toContainText('min')                        // the queue's estimate (K2c)
  await expect(page.locator('[data-testid="draft-foot"]')).toContainText('Render the stale ▶ · 2 nodes')
  const editor = page.locator('[data-testid="draft-editor"]')
  await expect(editor.locator('.d-node')).toHaveCount(2)
  await expect(editor.locator('.react-flow__edge')).toHaveCount(1)
  await editor.locator('.d-node[data-id="clip"]').click()                                                   // a pick in the editor is the stack's
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('[data-testid="draft-viewer"]')).toContainText('Not made yet')
  await stack.locator('.d-item[data-id="still"]').click()                                                    // and the stack's in the editor
  await expect(editor.locator('.d-node[data-id="still"]')).toHaveClass(/picked/)
  await page.screenshot({ path: 'node_modules/.e2e/k3b-draft-before.png' })
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'done', { timeout: 60_000 })
  await expect(stack.locator('.d-item[data-id="clip"] .d-takes')).toHaveText('1 take')
  await expect(page.locator('[data-testid="draft-picture"]')).toBeVisible()                                   // the still's take
  await stack.locator('.d-item[data-id="clip"]').click()
  await expect(page.locator('[data-testid="draft-video"]')).toBeVisible()                                     // the clip's take plays
  await expect(page.locator('[data-testid="draft-foot"]')).toContainText('Render the stale ▶')
  await expect(page.locator('[data-testid="draft-foot"]')).not.toContainText('node')
  await page.screenshot({ path: 'node_modules/.e2e/k3b-draft.png' })
})

test("Draft, editing (K3c, D210/D211 · proto03 13): a node added from the Add menu, wired by a drag, set in the Inspector from its declarations, rendered; a second take and the first one held; a wire dropped on empty space offers what takes it; two nodes grouped, the group opened and left; a wire removed", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Edit ${tag}`, scene: 'new' })
  const made = await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, {})
  const gid = made.versions[0].draft_graph_id
  const g0 = await api<{ revision: number }>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g0.revision, graph: { ...g0, nodes: [{ id: 'still', kind: 'picture_asset', props: { asset_id: pic }, at: [0, 0] }] } })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
  const editor = page.locator('[data-testid="draft-editor"]'), insp = page.locator('[data-testid="draft-inspector"]')
  const card = (id: string) => editor.locator(`.react-flow__node[data-id="${id}"]`)
  await expect(card('still')).toBeVisible()
  // Add ▾ — every kind; Picture to clip lands, picked in the Inspector
  await editor.locator('.d-editor-bar button', { hasText: 'Add ▾' }).click()
  await page.locator('.ctx-menu button.item', { hasText: 'Picture to clip · GPU' }).click()
  await expect(card('picture_to_clip')).toBeVisible()
  await expect(insp).toHaveAttribute('data-node', 'picture_to_clip')
  // a wire drawn from the picture's out to the clip's start
  const drag = async (from: Locator, to: { x: number; y: number }) => {
    const f = (await from.boundingBox())!
    await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x, to.y, { steps: 12 })
    await page.mouse.up()
  }
  const settled = async (l: Locator) => { let was = ''; await expect.poll(async () => { const b = JSON.stringify(await l.boundingBox()); const same = b === was; was = b; return same }, { intervals: [150] }).toBe(true) }
  await settled(card('picture_to_clip'))                                                                      // the editor fits its nodes once measured
  const startBox = (await card('picture_to_clip').locator('.react-flow__handle.target').first().boundingBox())!
  await drag(card('still').locator('.react-flow__handle.source'), { x: startBox.x + startBox.width / 2, y: startBox.y + startBox.height / 2 })
  await expect(editor.locator('.react-flow__edge')).toHaveCount(1)
  // the Inspector's rows are the declarations (I2V's own labels); set the clip small and short
  await expect(insp.locator('[data-testid="draft-props"] label', { hasText: /^camera/ })).toHaveCount(1)
  const setText = async (key: string, v: string) => { const f = insp.locator(`[data-prop="${key}"]`); await f.fill(v); await f.blur() }
  await insp.locator('[data-prop="model_id"]').selectOption(caps.defaults.i2v)                       // KY6: the model is picked, not typed
  await setText('prompt_text', `drift ${tag}`)
  for (const [k, v] of [['frames', '9'], ['fps', '16'], ['width', '832'], ['height', '480']]) await setText(k, v)
  await expect.poll(async () => (await api<{ nodes: { id: string; props: Record<string, unknown> }[] }>('GET', `/graphs/${gid}`)).nodes.find((n) => n.id === 'picture_to_clip')?.props,
    { timeout: 10_000 }).toEqual({ prompt_text: `drift ${tag}`, frames: 9 })                          // a value equal to its declared default is the default: not written
  const stack = page.locator('[data-testid="draft-stack"]')
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(stack.locator('.d-item[data-id="picture_to_clip"]')).toHaveAttribute('data-state', 'done', { timeout: 60_000 })
  // a second take after a change; the first one held — what the node gives, whatever its settings say
  await stack.locator('.d-item[data-id="picture_to_clip"]').click()
  await setText('prompt_text', `drift slower ${tag}`)
  await expect(stack.locator('.d-item[data-id="picture_to_clip"]')).toHaveAttribute('data-state', 'stale')
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(insp.locator('[data-testid="draft-takes"] .d-take')).toHaveCount(2, { timeout: 60_000 })
  await insp.locator('[data-testid="draft-takes"] .d-take[data-take="0"]').click()
  await expect(insp.locator('.d-take[data-take="0"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-testid="draft-viewer"]')).toHaveAttribute('data-take', '0')
  await expect(stack.locator('.d-item[data-id="picture_to_clip"] .d-takes')).toHaveText('2 takes · take 1 held')
  await expect(card('picture_to_clip').locator('.d-held')).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/k3c-draft-edit.png' })
  await insp.locator('button', { hasText: 'Follow the settings' }).click()
  await expect(insp.locator('.d-take[aria-pressed="true"]')).toHaveCount(0)
  // a wire from the clip's out dropped on empty space: the Add menu of what takes a clip
  const pane = (await editor.locator('.d-flow').boundingBox())!
  await drag(card('picture_to_clip').locator('.react-flow__handle.source'), { x: pane.x + pane.width / 2, y: pane.y + pane.height - 20 })
  await expect(page.locator('.ctx-menu')).toContainText('Add — takes clip')
  await page.keyboard.press('Escape')
  // both chosen (shift-click) and grouped: the stack lists them under the group; the group opened and left
  await card('still').click()
  await card('picture_to_clip').click({ modifiers: ['Shift'] })
  await editor.locator('.d-editor-bar button', { hasText: 'Group…' }).click()
  await page.locator('.modal.ask input').fill('the move')
  await page.locator('.modal.ask button.primary').click()
  await expect(card('group')).toBeVisible()
  await expect(stack.locator('.d-group')).toHaveText('the move')
  await expect(stack.locator('.d-item[data-id="group/picture_to_clip"]')).toHaveAttribute('data-state', 'done')      // nothing turned stale
  await expect(async () => {                                                                    // under a full run's load the two clicks can land too far apart
    await card('group').dblclick()
    await expect(editor).toHaveAttribute('data-path', 'group', { timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
  await expect(card('picture_to_clip')).toBeVisible()
  await expect(editor.locator('.d-crumbs')).toContainText('the move')
  await page.screenshot({ path: 'node_modules/.e2e/k3c-draft-group.png' })
  // the wire inside removed from its right-click menu
  const edge = editor.locator('.react-flow__edge').first()
  const eb = (await edge.boundingBox())!
  await edge.locator('.react-flow__edge-interaction').dispatchEvent('contextmenu', { clientX: eb.x + eb.width / 2, clientY: eb.y + eb.height / 2, button: 2 })
  await page.locator('.ctx-menu button.item', { hasText: 'Remove the wire' }).click()
  await expect(editor.locator('.react-flow__edge')).toHaveCount(0)
  await expect(page.locator('[data-testid="draft-problems"]')).toContainText("its input 'start' is not connected")
  await editor.locator('.d-editor-bar button[aria-label="Up"]').click()
  await expect(editor).toHaveAttribute('data-path', '')
})

test("Draft from a starter (K3d, D210 · proto03 13): an old link to Process lands in Draft (D263: Process retired, no Settings switch); One pass from the empty state renders the scene's passes and depth sequence, wires the passes → Redraw → Clip from depth and runs; Settings shows Process again", async ({ page }) => {
  test.setTimeout(240_000)
  const tag = Date.now().toString(36)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Start ${tag}`, scene: 'new' })
  const shot = (await api<{ items: { id: string; versions: { stage_id: string | null; draft_graph_id: string | null }[] }[] }>('GET', '/story/shots')).items.find((x) => x.id === a.shot_id)!
  const st = await api<Record<string, unknown> & { id: string }>('GET', `/stages/${shot.versions[0].stage_id}`)
  await api('PUT', `/stages/${st.id}`, { ...st, range: { start: 0, end: 8 } })                              // nine frames: a short depth sequence
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/process`)                                            // an old link to Process
  const clay = page.locator('[data-testid="clay-layer"]')
  await expect(clay).toHaveAttribute('data-mode', 'draft')
  await expect(page.locator('[data-testid="clay-shot-modes"] button')).toHaveCount(3)                       // Scene · Draft · Post (WF8)
  await page.locator('button[aria-label="app menu"]').click()                                               // D263: no Settings switch for Process
  await page.locator('.menu button', { hasText: /^Settings…/ }).click()
  await expect(page.getByLabel('show Process')).toHaveCount(0)
  await page.locator('.modal-backdrop').click({ position: { x: 4, y: 4 } })
  const layered = page.locator('[data-testid="draft-none"] [data-starter="layered"]')                            // D267: no final shot yet — its tile says what to make
  await expect(layered.locator('.d-starter-go')).toBeDisabled()
  await expect(layered.locator('.d-need.no').first()).toContainText("the scene's layers")
  await expect(layered.locator('.d-need.no button', { hasText: 'make them' })).toBeVisible()
  await expect(page.locator('[data-testid="draft-none"]')).toBeVisible()
  await page.locator('[data-testid="draft-none"] [data-starter="one_pass"] .d-starter-go').click()
  const stack = page.locator('[data-testid="draft-stack"]')
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'owed', { timeout: 90_000 })
  for (const id of ['clay_pass', 'depth_pass', 'still', 'depth_sequence']) await expect(stack.locator(`.d-item[data-id="${id}"]`)).toHaveCount(1)
  await expect(page.locator('[data-testid="draft-problems"]')).toHaveCount(0)
  const gid = (await api<{ items: { id: string; versions: { draft_graph_id: string | null }[] }[] }>('GET', '/story/shots')).items.find((x) => x.id === a.shot_id)!.versions[0].draft_graph_id!
  const g = await api<{ nodes: { id: string; kind: string; inputs: Record<string, { node: string }> }[] }>('GET', `/graphs/${gid}`)
  const by = Object.fromEntries(g.nodes.map((n) => [n.id, n]))
  expect([by.still.kind, by.still.inputs.picture.node, by.clip.kind, by.clip.inputs.start.node, by.clip.inputs.guide.node])
    .toEqual(['redraw', 'clay_pass', 'clip_from_depth', 'still', 'depth_sequence'])
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'done', { timeout: 90_000 })
  await expect(stack.locator('.d-item[data-id="still"]')).toHaveAttribute('data-state', 'done')
  await page.screenshot({ path: 'node_modules/.e2e/k3d-one-pass.png' })
})

test("Post's graph (K4b, D210/D204 · proto03 14): made from Post's Graph view on the shot's draft — its bottom reads the draft's output (the draft's file, nothing copied), rendered; a change in the draft shows Post stale at once", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const [p1, p2] = [await freePicture(`${tag}a`), await freePicture(`${tag}b`)]
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Post ${tag}`, scene: 'new' })
  const made = await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, {})
  const gid = made.versions[0].draft_graph_id
  const g0 = await api<{ revision: number }>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g0.revision, graph: { ...g0, output: 'still', nodes: [{ id: 'still', kind: 'picture_asset', props: { asset_id: p1 } }] } })
  await api('POST', `/graphs/${gid}/run`)
  await expect.poll(async () => (await api<{ nodes: { takes: unknown[] }[] }>('GET', `/graphs/${gid}`)).nodes[0].takes.length, { timeout: 20_000 }).toBe(1)
  await page.goto(`${appUrl()}#post/${a.shot_id}`)
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()
  await page.locator('[data-testid="post-views"] button[data-view="graph"]').click()
  await page.locator('[data-testid="post-graph-none"] button', { hasText: 'Make the Post graph' }).click()
  const stack = page.locator('[data-testid="post-layer"] [data-testid="draft-stack"]')
  await expect(stack.locator('.d-item[data-id="draft"]')).toHaveAttribute('data-state', 'owed')
  await expect(stack.locator('.d-item[data-id="draft"] .d-out')).toHaveCount(1)                                        // Post's output: the draft read
  await page.locator('[data-testid="post-layer"] [data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(stack.locator('.d-item[data-id="draft"]')).toHaveAttribute('data-state', 'done', { timeout: 20_000 })
  await expect(page.locator('[data-testid="post-layer"] [data-testid="draft-picture"]')).toBeVisible()
  const shot = (await api<{ items: { id: string; versions: { post_graph_id: string | null }[] }[] }>('GET', '/story/shots')).items.find((x) => x.id === a.shot_id)!
  type Take = { outputs: Record<string, { paths: string[]; asset_id: string | null }> }
  const post = await api<{ nodes: { takes: Take[] }[] }>('GET', `/graphs/${shot.versions[0].post_graph_id}`)
  const draft = await api<{ revision: number; nodes: { takes: Take[] }[] }>('GET', `/graphs/${gid}`)
  expect(post.nodes[0].takes[0].outputs.picture.paths).toEqual(draft.nodes[0].takes[0].outputs.out.paths)            // the draft's file, not a copy
  await page.screenshot({ path: 'node_modules/.e2e/k4b-post-graph.png' })
  // a change in Clay: Post's reader stale at once (graph.updated of the draft refreshes Post)
  const d1 = await api<Record<string, unknown> & { revision: number; nodes: Record<string, unknown>[] }>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: d1.revision, graph: { ...d1, nodes: [{ ...d1.nodes[0], props: { asset_id: p2 } }] } })
  await expect(stack.locator('.d-item[data-id="draft"]')).toHaveAttribute('data-state', 'stale', { timeout: 10_000 })
  await page.locator('[data-testid="post-views"] button[data-view="composition"]').click()                             // the compositor as it was
  await expect(page.locator('[data-testid="post-viewer"]')).toBeVisible()
})

test("Post's composition from the graph (K4d, D210 · proto03 14): Write the composition — a layer per step over the draft, the draft's own frames (nothing copied); the draft rendered again shows the composition behind, Write it again keeps the final and its edits", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Compose ${tag}`, scene: 'new' })
  const gid = (await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, {})).versions[0].draft_graph_id
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const clip = (prompt: string) => ({ id: 'clip', kind: 'picture_to_clip', props: { model_id: caps.defaults.i2v, width: 832, height: 480, frames: 9, fps: 16, prompt_text: prompt }, inputs: { start: { node: 'still', out: 'out' } } })
  type G = Record<string, unknown> & { revision: number; nodes: { id: string; takes: unknown[] }[] }
  const g0 = await api<G>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g0.revision, graph: { ...g0, output: 'clip', nodes: [{ id: 'still', kind: 'picture_asset', props: { asset_id: pic } }, clip(`drift ${tag}`)] } })
  await api('POST', `/graphs/${gid}/run`)
  const made = async (n: number) => expect.poll(async () => (await api<G>('GET', `/graphs/${gid}`)).nodes.find((x) => x.id === 'clip')!.takes.length, { timeout: 60_000 }).toBe(n)
  await made(1)
  const pid = (await api<{ versions: { post_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/post`, {})).versions[0].post_graph_id
  await page.goto(`${appUrl()}#post/${a.shot_id}`)
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()
  await page.locator('[data-testid="post-views"] button[data-view="graph"]').click()
  await page.locator('[data-testid="post-layer"] button', { hasText: 'Write the composition' }).click()
  const line = page.locator('[data-testid="post-draft"]')
  await expect(line).toHaveAttribute('data-graph', 'true', { timeout: 20_000 })                                       // the Composition view, on the graph's final
  await expect(page.locator('[data-testid="post-views"] button[data-view="composition"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(line).toContainText('the Post graph · 0 steps · 9 f @ 16 · 832×480')
  type F = { id: string; shot_id: string | null; from_graph: string | null; layers: { id: string; frames_from: string | null }[] }
  const fin = (await api<{ items: F[] }>('GET', '/finals')).items.find((x) => x.shot_id === a.shot_id)!
  expect(fin.from_graph).toBe(pid)
  expect(fin.layers.map((x) => x.id)).toEqual(['draft'])
  expect(fin.layers[0].frames_from).toMatch(/^clips\//)                                                              // the draft's own frames
  await page.screenshot({ path: 'node_modules/.e2e/k4d-composition.png' })
  // the draft made again: the composition says the graph moved on; written again, the same final
  const g1 = await api<G>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g1.revision, graph: { ...g1, nodes: [g1.nodes[0], { ...clip(`drift further ${tag}`), takes: g1.nodes[1].takes }] } })
  await api('POST', `/graphs/${gid}/run`)
  await made(2)
  await expect(line.locator('[data-behind]')).toHaveText(/1 changed/, { timeout: 20_000 })
  await line.locator('button', { hasText: 'Write it again' }).click()
  await expect(line.locator('[data-behind]')).toHaveCount(0, { timeout: 20_000 })
  const again = (await api<{ items: F[] }>('GET', '/finals')).items.filter((x) => x.shot_id === a.shot_id)
  expect(again.map((x) => x.id)).toEqual([fin.id])                                                                  // one Post per version
  expect(again[0].layers[0].frames_from).not.toBe(fin.layers[0].frames_from)
})

test("Make it a graph (K4e, D210 · proto03 14): a Post made before the graphs opens as it is and offers Make it a graph… — asked first; made a graph, the composition is the same (its revision unchanged), the draft is the layers from before and the shot has a Post graph", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Convert ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `take ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null; post_graph_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  const fin = await api<{ id: string }>('POST', '/finals/from-take', { shot_id: a.shot_id, version: 'v1' })
  await api('POST', `/finals/${fin.id}/composition`)
  const before = await api<{ revision: number; layers: { id: string; layer: number }[] }>('GET', `/finals/${fin.id}/composition`)
  await openShell(page, `post/${a.shot_id}`)
  const line = page.locator('[data-testid="post-draft"]')
  await expect(line).toContainText('made before the graphs', { timeout: 20_000 })                                     // opens as it is, the offer beside it
  await expect(line).not.toHaveAttribute('data-graph', 'true')
  await line.locator('button', { hasText: 'Make it a graph' }).click()
  await page.locator('.modal.ask button', { hasText: 'Make it a graph' }).click()                                      // asked first
  await expect(line).toHaveAttribute('data-graph', 'true', { timeout: 20_000 })
  await expect(line.locator('[data-kept]')).toContainText('the layers from before')
  await expect(line.locator('button', { hasText: "Use the draft graph's output" })).toBeVisible()
  const after = await api<{ revision: number; graph_id: string | null; layers: { id: string; layer: number }[] }>('GET', `/finals/${fin.id}/composition`)
  expect(after.revision).toBe(before.revision)                                                                       // the same composition: no edit made
  expect(after.layers.map((x) => x.layer)).toEqual(before.layers.map((x) => x.layer))
  const pid = (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].post_graph_id
  expect(after.graph_id).toBe(pid)
  await page.screenshot({ path: 'node_modules/.e2e/k4e-made-a-graph.png' })
  await page.locator('[data-testid="post-views"] button[data-view="graph"]').click()                                   // the Post graph: the draft at its bottom
  await expect(page.locator('[data-testid="post-layer"] [data-testid="draft-stack"] .d-item[data-id="draft"]')).toBeVisible()
})

test("the sketch layer (K5b–K5c, proto03 15): Draw drags a stroke over the scene with the mouse — kept with the scene in a key at the playhead; Erase takes it away with a drag across it, Undo brings it back; the sketch comes back after a reload; a key at 24 copies the drawing, a stroke there goes into it, the key at 0 holds before it", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const { stage } = await clayShot(page, `Sketch ${tag}`)
  type S = { sketch: { id: string; keys: { frame: number; strokes: { points: number[][]; width: number }[] }[] }[] }
  const strokes = async () => (await api<S>('GET', `/stages/${stage}`)).sketch[0]?.keys[0]?.strokes.length ?? 0
  await page.locator('.gizmo-bar').getByRole('button', { name: /^Draw/ }).click()
  await expect(page.locator('[data-testid="sketch-bar"]')).toBeVisible()
  await expect(page.locator('.stage-empty')).toBeVisible()                                                // nothing in the scene yet
  const box = (await page.locator('canvas.stage-canvas').boundingBox())!
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  const at = (i: number) => ({ x: cx - 100 + i * 10, y: cy + Math.sin(i / 3) * 24 })
  await page.mouse.move(at(0).x, at(0).y)
  await page.mouse.down()
  for (let i = 1; i <= 20; i++) await page.mouse.move(at(i).x, at(i).y)
  await page.mouse.up()
  await expect.poll(strokes, { timeout: 10_000 }).toBe(1)
  await expect(page.locator('.stage-empty')).toHaveCount(0)                                               // K5e: a board of strokes is not an empty scene
  const sk = (await api<S>('GET', `/stages/${stage}`)).sketch[0]
  expect(sk.id).toBe('sk1')
  expect(sk.keys.map((k) => k.frame)).toEqual([0])                                                       // a key at the playhead
  expect(sk.keys[0].strokes[0].points.length).toBeGreaterThan(3)                                         // a wavy line, thinned, still a curve
  expect(sk.keys[0].strokes[0].points.length).toBeLessThan(21)
  await expect(page.locator('[data-testid="sketch-bar"] .chip[data-layer="sk1"]')).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/k5b-sketch.png' })
  // Erase: a drag across the stroke
  await page.locator('.gizmo-bar').getByRole('button', { name: /^Erase/ }).click()
  await page.mouse.move(at(10).x, at(10).y - 40)
  await page.mouse.down()
  for (let i = 1; i <= 8; i++) await page.mouse.move(at(10).x, at(10).y - 40 + i * 10)
  await page.mouse.up()
  await expect.poll(strokes, { timeout: 10_000 }).toBe(0)
  await page.locator('.gizmo-bar').getByRole('button', { name: /^Undo/ }).click()                          // the stage's own undo
  await expect.poll(strokes, { timeout: 10_000 }).toBe(1)
  await page.reload()
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await page.locator('.gizmo-bar').getByRole('button', { name: /^Draw/ }).click()
  await expect(page.locator('[data-testid="sketch-bar"] .chip[data-layer="sk1"]')).toBeVisible()          // kept with the scene
  expect(await strokes()).toBe(1)
  // K5c: keyed on the timeline — a key at 24 copies the drawing there; a stroke drawn at 24 goes into it; at 10 the key at 0 holds
  const keysOf = async () => (await api<S>('GET', `/stages/${stage}`)).sketch[0].keys.map((k) => [k.frame, k.strokes.length])
  const tl = page.locator('.stage-timeline')
  await expect(tl.locator('[data-row="skt:sk1"] .tl-key')).toHaveCount(1)
  await tl.locator('.frame-field').fill('24'); await tl.locator('.frame-field').dispatchEvent('change')
  await page.locator('[data-testid="sketch-bar"]').getByRole('button', { name: 'Key the drawing here' }).click()
  await expect.poll(keysOf, { timeout: 10_000 }).toEqual([[0, 1], [24, 1]])
  await page.mouse.move(at(0).x, at(0).y + 80)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++) await page.mouse.move(at(i).x, at(i).y + 80)
  await page.mouse.up()
  await expect.poll(keysOf, { timeout: 10_000 }).toEqual([[0, 1], [24, 2]])                             // into the key at 24, the one at 0 untouched
  await expect(tl.locator('[data-row="skt:sk1"] .tl-key')).toHaveCount(2)
  await expect(page.locator('[data-testid="sketch-bar"] [data-sketch-key]')).toHaveText('key at 24')
  await tl.locator('.frame-field').fill('10'); await tl.locator('.frame-field').dispatchEvent('change')
  await expect(page.locator('[data-testid="sketch-bar"] [data-sketch-key]')).toHaveText('drawing into the key at 0')   // the key at 0 holds at 10
  await tl.locator('.frame-field').fill('30'); await tl.locator('.frame-field').dispatchEvent('change')
  await page.screenshot({ path: 'node_modules/.e2e/k5c-sketch-keys.png' })
})

test("the sketch pass and its reader (K5d, D212 · proto03 15): Draft's From a sketch renders the scene's passes — the sketch among them, its strokes black on white through the shot's camera — and wires the sketch pass → Redraw → Picture to clip; Redraw runs E81's Klein job on it (t2i, the sketch as image 1, the sketch lead)", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Board ${tag}`, scene: 'new' })
  const sid = (await api<{ versions: { stage_id: string }[] }>('GET', `/story/shots/${a.shot_id}`)).versions[0].stage_id
  type St = Record<string, unknown> & { cameras: { id: string; target: number[] }[]; passes: { camera_id: string; assets: Record<string, string> }[] }
  const st = await api<St>('GET', `/stages/${sid}`)
  const [tx, ty, tz] = st.cameras[0].target                                                                    // strokes where the shot's camera looks
  const line = (dy: number) => ({ points: [[tx - 0.8, ty + dy, tz], [tx, ty + dy + 0.3, tz], [tx + 0.8, ty + dy, tz]], width: 4, colour: '#e8a33d' })
  await api('PUT', `/stages/${sid}`, { ...st, range: { start: 0, end: 8 }, sketch: [{ id: 'sk1', name: 'Board', colour: '#e8a33d', shown: true, keys: [{ frame: 0, strokes: [line(0), line(-0.5)] }] }] })
  await openShell(page, `shots/${a.shot_id}/clay`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  await page.locator('[data-testid="clay-shot-modes"] button', { hasText: 'Draft' }).click()
  await page.locator('[data-testid="draft-none"] [data-starter="from_sketch"] .d-starter-go').click()
  const stack = page.locator('[data-testid="draft-stack"]')
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'owed', { timeout: 60_000 })
  for (const id of ['sketch_pass', 'still']) await expect(stack.locator(`.d-item[data-id="${id}"]`)).toHaveCount(1)
  await expect(page.locator('[data-testid="draft-problems"]')).toHaveCount(0)
  const entry = (await api<St>('GET', `/stages/${sid}`)).passes.find((p) => p.camera_id === st.cameras[0].id)!
  expect(Object.keys(entry.assets).sort()).toEqual(['clay', 'depth', 'mask', 'normal', 'pose', 'sketch'])          // the sixth pass, as strokes show
  const ink = await page.evaluate(async ([port, token, aid]) => {                                              // black on white, whatever the strokes' colour
    const bmp = await createImageBitmap(await (await fetch(`http://127.0.0.1:${port}/assets/${aid}/file`, { headers: { 'X-Loom-Token': token } })).blob())
    const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0)
    const px = g.getImageData(0, 0, bmp.width, bmp.height).data
    let white = 0, dark = 0, coloured = 0
    for (let i = 0; i < px.length; i += 4) {
      const [r, gr, b] = [px[i], px[i + 1], px[i + 2]]
      if (Math.max(r, gr, b) - Math.min(r, gr, b) > 40) coloured++
      else if (r > 240) white++
      else if (r < 80) dark++
    }
    const n = px.length / 4
    return { white: white / n, dark: dark / n, coloured: coloured / n }
  }, [env().port, env().token, entry.assets.sketch] as const)
  expect(ink.white).toBeGreaterThan(0.9)
  expect(ink.dark).toBeGreaterThan(0.002)
  expect(ink.coloured).toBe(0)
  const gid = (await api<{ versions: { draft_graph_id: string | null }[] }>('GET', `/story/shots/${a.shot_id}`)).versions[0].draft_graph_id!
  type N = { id: string; kind: string; props: Record<string, unknown>; inputs: Record<string, { node: string }>; takes: { job_ids: string[] }[] }
  const by = Object.fromEntries((await api<{ nodes: N[] }>('GET', `/graphs/${gid}`)).nodes.map((n) => [n.id, n]))
  expect([by.sketch_pass.props.asset_id, by.still.kind, by.still.inputs.picture.node, by.clip.kind, by.clip.inputs.start.node])
    .toEqual([entry.assets.sketch, 'redraw', 'sketch_pass', 'picture_to_clip', 'still'])
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect(stack.locator('.d-item[data-id="still"]')).toHaveAttribute('data-state', 'done', { timeout: 60_000 })
  await stack.locator('.d-item[data-id="sketch_pass"]').click()                                                 // the pass in the viewer: the strokes, black on white
  await expect(page.locator('[data-testid="draft-picture"]')).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/k5d-from-a-sketch.png' })
  const still = (await api<{ nodes: N[] }>('GET', `/graphs/${gid}`)).nodes.find((n) => n.id === 'still')!
  const job = await api<{ recipe: { kind: string; refs: { asset_id: string }[]; prompt_text: string } }>('GET', `/jobs/${still.takes.at(-1)!.job_ids[0]}`)
  expect([job.recipe.kind, job.recipe.refs[0].asset_id]).toEqual(['t2i', entry.assets.sketch])                   // E81's Klein job: the sketch as image 1
  expect(job.recipe.prompt_text).toMatch(/^Image 1 is a rough sketch of this exact shot/)
  await expect(stack.locator('.d-item[data-id="clip"]')).toHaveAttribute('data-state', 'done', { timeout: 90_000 })
})

test("the shot's level (K6a, D211 · proto03 16): a shot node's double-click opens the shot as its parts — Scene, Lines, Draft, Post, Output, each with its state and line; the picked part in the Inspector; the place kept over a reload; the breadcrumb and the node's right-click go between the episode and the shot", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Level ${tag}`, scene: 'new' })
  const rev = (await api<{ nodes: { id: string; revision: number }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === a.id)!.revision
  await api('PATCH', `/story/flow/nodes/${a.id}`, { revision: rev, lines: [{ speaker: null, text: `Where is the ferry ${tag}?`, audio_asset_id: null, audio_text: null }] })
  const gid = (await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, {})).versions[0].draft_graph_id
  const g0 = await api<Record<string, unknown> & { revision: number }>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g0.revision, graph: { ...g0, output: 'still', nodes: [{ id: 'still', kind: 'picture_asset', props: { asset_id: pic } }] } })
  await api('POST', `/graphs/${gid}/run`)
  await expect.poll(async () => (await api<{ nodes: { takes: unknown[] }[] }>('GET', `/graphs/${gid}`)).nodes[0].takes.length, { timeout: 20_000 }).toBe(1)
  await openShell(page, 'shots/flow')
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
  await page.locator('.react-flow__node[data-id="' + a.id + '"]').dblclick()
  const level = page.locator('[data-testid="shot-level"]')
  await expect(level).toHaveAttribute('data-shot', a.shot_id)
  const part = (id: string) => level.locator(`.lv-node[data-part="${id}"]`)
  await expect(level.locator('.lv-node')).toHaveCount(5)
  await expect(part('scene')).toHaveAttribute('data-state', 'done')
  await expect(part('lines')).toHaveAttribute('data-state', 'owed')
  await expect(part('lines').locator('[data-line]')).toHaveText('1 line · 0 voiced')
  await expect(part('draft')).toHaveAttribute('data-state', 'done')
  await expect(part('draft').locator('img')).toBeVisible()                                                     // its output's take
  await expect(part('post')).toHaveAttribute('data-state', 'none')
  await expect(part('output')).toHaveAttribute('data-state', 'owed')
  await expect(level.locator('.react-flow__edge')).toHaveCount(4)                                              // Scene → Draft → Post → Output, Lines → Post
  await expect(page.locator('[data-testid="level-bar"] [data-crumb="1"]')).toHaveText(`Level ${tag}`)
  await part('draft').click()
  const insp = page.locator('[data-testid="level-inspector"]')
  await expect(insp).toHaveAttribute('data-part', 'draft')
  await expect(insp.locator('[data-testid="level-picture"]')).toBeVisible()
  await expect(insp.getByRole('button', { name: /^Open/ })).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/k6a-shot-level.png' })
  expect(new URL(page.url()).hash).toBe(`#shots/${a.shot_id}/level`)
  await page.reload()                                                                                          // the place kept
  await expect(page.locator('[data-testid="shot-level"]')).toHaveAttribute('data-shot', a.shot_id)
  await page.locator('[data-testid="level-bar"] [data-crumb="0"]').click()                                     // the episode's crumb: back to the Flow
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
  await expect.poll(() => new URL(page.url()).hash).toBe(`#shots/${a.shot_id}/flow`)
  await page.locator('.react-flow__node[data-id="' + a.id + '"]').click({ button: 'right' })                  // the node's right-click: the same way in
  await page.locator('.ctx-menu button', { hasText: "Open the shot's level" }).click()
  await expect(page.locator('[data-testid="shot-level"]')).toHaveAttribute('data-shot', a.shot_id)
  await page.locator('[data-testid="level-bar"] button[aria-label="◂ Up"]').click()                            // ◂ Up
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
})

test("Draft and Post inside the shot's level (K6b, D211 · proto03 16): the Draft part opens the draft in Story — the stack, the viewer, the node editor and its breadcrumb from the episode; a group opened goes into the place and survives a reload; the node picked there is picked in Clay's Draft, whose shot crumb comes back to Story; the Post part offers its graph; the crumbs go up", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Inside ${tag}`, scene: 'new' })
  const gid = (await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, {})).versions[0].draft_graph_id
  type G = Record<string, unknown> & { revision: number; nodes: { id: string; kind: string; graph?: unknown }[] }
  const g0 = await api<G>('GET', `/graphs/${gid}`)
  const g1 = await api<G>('PUT', `/graphs/${gid}`, { base: g0.revision, graph: { ...g0, output: 'still', nodes: [{ id: 'still', kind: 'picture_asset', props: { asset_id: pic } }, { id: 'ref', kind: 'picture_asset', props: { asset_id: pic } }] } })
  const g2 = await api<G>('POST', `/graphs/${gid}/pack`, { base: g1.revision, nodes: ['ref'], name: 'the reference' })
  const group = g2.nodes.find((n) => n.graph)!.id
  await openShell(page, 'shots/flow')
  await page.locator('.react-flow__node[data-id="' + a.id + '"]').dblclick()
  await page.locator('[data-testid="shot-level"] .lv-node[data-part="draft"]').dblclick()                      // Draft, inside Story
  const inside = page.locator('[data-testid="story-inside"]')
  await expect(inside).toHaveAttribute('data-part', 'draft')
  const editor = page.locator('[data-testid="draft-editor"]')
  await expect(page.locator('[data-testid="draft-stack"] .d-item[data-id="still"]')).toBeVisible()
  await expect(editor.locator('.d-crumbs [data-crumb="episode"]')).toBeVisible()
  await expect(editor.locator('.d-crumbs [data-crumb="shot"]')).toHaveText(`Inside ${tag}`)
  await expect(editor.locator('.d-crumbs [data-crumb="graph"]')).toHaveText('Draft')
  expect(new URL(page.url()).hash).toBe(`#shots/${a.shot_id}/draft`)
  await editor.locator(`.react-flow__node[data-id="${group}"]`).dblclick()                                     // a group: the place follows
  await expect(editor).toHaveAttribute('data-path', group)
  await expect.poll(() => new URL(page.url()).hash).toBe(`#shots/${a.shot_id}/draft/${group}`)
  await page.screenshot({ path: 'node_modules/.e2e/k6b-draft-inside.png' })
  await page.reload()                                                                                          // the place kept, the group open again
  await expect(page.locator('[data-testid="draft-editor"]')).toHaveAttribute('data-path', group, { timeout: 15_000 })
  await page.locator('[data-testid="draft-editor"] .d-crumbs [data-crumb="graph"]').click()                     // the graph's crumb: its top
  await expect(page.locator('[data-testid="draft-editor"]')).toHaveAttribute('data-path', '')
  await page.locator('[data-testid="draft-stack"] .d-item[data-id="still"]').click()                            // picked in Story …
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')
  await expect(page.locator('[data-testid="draft-stack"] .d-item.picked')).toHaveAttribute('data-id', 'still')    // … picked in Clay's Draft (one store)
  await page.locator('[data-testid="draft-editor"] .d-crumbs [data-crumb="shot"]').click()                     // Clay's shot crumb: Story at the shot's level
  await expect(page.locator('[data-testid="shot-level"]')).toHaveAttribute('data-shot', a.shot_id)
  await page.locator('[data-testid="shot-level"] .lv-node[data-part="post"]').dblclick()                       // Post: none yet, offered
  await expect(page.locator('[data-testid="story-inside"]')).toHaveAttribute('data-part', 'post')
  await expect(page.locator('[data-testid="story-post-none"] button', { hasText: 'Make the Post graph' })).toBeVisible()
  await page.locator('[data-testid="level-bar"] button[aria-label="◂ Up"]').click()                            // ◂ Up: the shot's level
  await expect(page.locator('[data-testid="shot-level"]')).toBeVisible()
  await page.locator('[data-testid="level-bar"] [data-crumb="0"]').click()                                     // the episode
  await expect(page.locator('[data-testid="flow-canvas"]')).toBeVisible()
})

test("view layers (K7a, proto03 17): a crate put in a new view layer from its Inspector leaves Main — the final has a layer of its own for it (its clay, depth and pose alone, on grey) and Main's plate and layers leave it out; the Outliner lists the layer, its eye hides it in the viewport only", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  await clayShot(page, `Layers ${tag}`)
  const img = await freePicture()
  const who = await api<{ id: string; name: string }>('POST', '/story/profiles', { name: `Vl ${tag}`, cls: 'character', hero_asset_id: img, appearance: 'a courier' })
  await api('PUT', `/story/profiles/${who.id}/versions/v1/anim-ref`, { side: 'front', asset_id: img })
  await libAdd(page, 'figures', who.name)
  await libAdd(page, 'blocks', 'block')                                                          // RS8: the room retired — a block as its back wall, in Main
  await page.evaluate(() => {
    const h = (window as unknown as { __loom2Stage: { state: () => { current: { objects: { id: string; kind: string }[] } }; setTransform: (id: string, t: object) => void } }).__loom2Stage
    const wall = h.state().current.objects.find((o) => o.kind === 'prop')!
    h.setTransform(wall.id, { pos: [0, 0, -4], rot: [0, 0, 0], scale: [12, 4, 0.2] })
  })
  await libAdd(page, 'blocks', 'block')                                                          // the crate (RS8: a block of its size)
  const crate = page.locator('.outl-row[data-kind="prop"]').last()                                             // the crate (a click on a picked row unpicks it)
  await expect(async () => {                                                                                    // the first click may only close the stand-ins' tiles
    if (!/active/.test((await crate.getAttribute('class')) ?? '')) await crate.click()
    await expect(page.locator('[data-testid="object-view-layer"]')).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  await page.locator('[data-testid="object-view-layer"]').selectOption('+')
  await page.locator('.modal.ask input').fill('Crowd'); await page.locator('.modal.ask button.primary').click()
  const row = page.locator('.outl-row[data-row="view-layer"]')
  await expect(row).toContainText('Crowd')
  await expect(row).toContainText('1 object')
  await expect(page.locator('.outl-row[data-kind="prop"] .vl-tag')).toHaveText('Crowd')
  await expect(page.locator('[data-testid="object-view-layer"]')).toHaveValue('vl1')
  // the eye: hidden in the viewport, still there to render
  await row.locator('button[title^="Hide in the viewport"]').click()
  await expect(row).toHaveClass(/hidden/)
  await page.screenshot({ path: 'node_modules/.e2e/k7a-view-layers.png' })
  await row.locator('button[title^="Show in the viewport"]').click()
  // the final: Main without the crate, the crate's view layer alone
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 12))
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await expect(page.locator('.modal.ask')).toContainText(/4 layers/)
  await page.locator('.modal.ask button.primary').click()
  await finalRows(page)
  await expect(page.locator('.final-section .final-row')).toBeVisible({ timeout: 60_000 })
  type Fin = { id: string; frames: number; layers: { id: string; kind: string; method: string; passes: Record<string, number> }[] }
  const stage = (await api<{ items: { id: string; name: string }[] }>('GET', '/stages')).items.find((s) => s.name === `Layers ${tag}`)!
  const fin = (await api<{ items: Fin[] }>('GET', `/finals?stage_id=${stage.id}`)).items[0]
  expect(fin.layers.map((l) => `${l.kind}/${l.id}`)).toEqual(['plate/plate', `figure/${fin.layers[1].id}`, 'view/view_vl1', 'shadows/shadows'])
  expect(fin.layers[2].passes).toEqual({ clay: 9, depth: 9, pose: 9 })
  const grey = await page.evaluate(async ([port, token, fid]) => {                                               // the share of the clay's own grey ground
    const share = async (lid: string) => {
      const bmp = await createImageBitmap(await (await fetch(`http://127.0.0.1:${port}/finals/${fid}/layers/${lid}/clay/0`, { headers: { 'X-Loom-Token': token } })).blob())
      const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0)
      const px = g.getImageData(0, 0, bmp.width, bmp.height).data
      let n = 0
      for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - 184) < 3 && Math.abs(px[i + 1] - 184) < 3 && Math.abs(px[i + 2] - 184) < 3) n++
      return n / (px.length / 4)
    }
    return { view: await share('view_vl1'), plate: await share('plate') }
  }, [env().port, env().token, fin.id] as const)
  expect(grey.view).toBeGreaterThan(0.85)                                                                      // the crate alone: the room is not there
  expect(grey.plate).toBeLessThan(grey.view)                                                                   // Main's plate is the room
})

test("a Scatter (K7b, proto03 17): added from the Outliner, it draws its figures from a World character, walks the clip picked in Motion and places them by count and seed — ordinary figures, bound and walking at their own pace; on a view layer of its own, the final has them as that layer", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  await clayShot(page, `Scatter ${tag}`)
  const who = await addCharacter(page)                                                                          // a figure on Main, and the character the crowd is drawn from
  await section(page, 'motion')
  const lib = page.locator('.motion-lib')
  await lib.locator('.motion-file-head', { hasText: 'test_rig' }).click()
  await lib.locator('.motion-clip', { hasText: 'Walk_RM' }).click()                                            // the clip they walk
  await section(page, 'scene')
  await libAction(page, 'lights', 'Add scatter')
  const f = page.locator('[data-testid="scatter-fields"]')
  await expect(f).toBeVisible()
  await f.locator('[data-scatter-chars] button', { hasText: who.name }).click()
  await f.locator('[data-scatter-clips] button', { hasText: 'the picked clip' }).click()
  await f.getByLabel('count').fill('4')
  await f.getByLabel('plant the feet').uncheck()                                                                // the test rig's hips glide without stepping (as the motion library's test)
  type Obj = { id: string; kind: string; profile_id: string | null; transform: { pos: number[] }; scatter: { entities: { profile_id: string }[]; actions: { clip: string }[]; count: number } | null }
  const stage = (await api<{ items: { id: string; name: string }[] }>('GET', '/stages')).items.find((s) => s.name === `Scatter ${tag}`)!
  await expect.poll(async () => { const sc = (await api<{ objects: Obj[] }>('GET', `/stages/${stage.id}`)).objects.find((o) => o.kind === 'scatter')?.scatter
    return sc ? `${sc.entities.map((e) => e.profile_id).join()} ${sc.actions.map((a) => a.clip).join()} ${sc.count}` : '' }, { timeout: 10_000 }).toBe(`${who.id} Walk_RM 4`)
  // its figures: four, bound to the character, walking (their places move between frames)
  const at = (fr: number) => page.evaluate((x) => (window as unknown as { __loom2Stage: { sampleAt: (f: number) => Promise<{ objects: Obj[] }> } }).__loom2Stage.sampleAt(x), fr)
  const f0 = (await at(0)).objects.filter((o) => o.id.includes('~')), f48 = (await at(48)).objects.filter((o) => o.id.includes('~'))
  expect(f0).toHaveLength(4)
  expect(f0.every((o) => o.kind === 'mannequin' && o.profile_id === who.id)).toBe(true)
  const moved = f0.filter((o, i) => Math.hypot(o.transform.pos[0] - f48[i].transform.pos[0], o.transform.pos[2] - f48[i].transform.pos[2]) > 0.2)
  expect(moved.length).toBeGreaterThan(0)
  await page.screenshot({ path: 'node_modules/.e2e/k7b-scatter.png' })
  // a view layer of its own; the final has its figures as that layer
  await page.locator('[data-testid="object-view-layer"]').selectOption('+')
  await page.locator('.modal.ask input').fill('Crowd'); await page.locator('.modal.ask button.primary').click()
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 12))
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await expect(page.locator('.modal.ask')).toContainText(/4 layers/)                                            // the plate, the character, the Crowd, the shadows
  await page.locator('.modal.ask button.primary').click()
  await finalRows(page)
  await expect(page.locator('.final-section .final-row')).toBeVisible({ timeout: 60_000 })
  type Fin = { layers: { id: string; kind: string; passes: Record<string, number> }[] }
  const fin = (await api<{ items: Fin[] }>('GET', `/finals?stage_id=${stage.id}`)).items[0]
  expect(fin.layers.map((l) => l.kind)).toEqual(['plate', 'figure', 'view', 'shadows'])
  expect(fin.layers[2].passes).toEqual({ clay: 9, depth: 9, pose: 9 })
})

test("keys on any property (K7c, proto03 17): a light's intensity keyed at 0 and 48 from its ◇ (a keyed field writes its key at the playhead), eased between, its lane on the timeline; Curves draws it, a key's right-click holds it, a drag moves a key", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const { stage } = await clayShot(page, `Keys ${tag}`)
  await libAction(page, 'lights', /^Add light$/)
  const slider = page.locator('input[aria-label="light intensity"]')
  const setRange = (v: number) => slider.evaluate((el, x) => { const i = el as HTMLInputElement; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, String(x)); i.dispatchEvent(new Event('input', { bubbles: true })) }, v)
  const tl = page.locator('.stage-timeline')
  const goTo = async (f: number) => { await tl.locator('.frame-field').fill(String(f)); await tl.locator('.frame-field').dispatchEvent('change') }
  await setRange(1)
  const key = page.locator('[data-key-prop="light.intensity"]')
  await expect(key).toHaveAttribute('data-state', 'none')
  await key.click()                                                                                          // Key it here, at 0
  await expect(key).toHaveAttribute('data-state', 'here')
  await goTo(48)
  await expect(key).toHaveAttribute('data-state', 'keyed')
  await setRange(6)                                                                                          // keyed: the field writes its key at 48
  await expect(key).toHaveAttribute('data-state', 'here')
  type K = { frame: number; value: number; ease: string }
  type S = { objects: { id: string; kind: string }[]; keyframes: { props?: Record<string, Record<string, K[]>> } }
  const keysOf = async () => { const d = await api<S>('GET', `/stages/${stage}`); const id = d.objects.find((o) => o.kind === 'light')?.id ?? ''; return (d.keyframes.props?.[id]?.['light.intensity'] ?? []).map((x) => [x.frame, x.value, x.ease]) }
  await expect.poll(keysOf, { timeout: 10_000 }).toEqual([[0, 1, 'ease'], [48, 6, 'ease']])
  const lane = tl.locator('[data-row^="prp:"]')
  await expect(lane.locator('.tl-key')).toHaveCount(2)
  const at = (fr: number) => page.evaluate(async (x) => (await (window as unknown as { __loom2Stage: { sampleAt: (f: number) => Promise<{ objects: { kind: string; light: { intensity: number } | null }[] }> } }).__loom2Stage.sampleAt(x)).objects.find((o) => o.kind === 'light')!.light!.intensity, fr)
  expect(await at(24)).toBeCloseTo(3.5)                                                                      // eased between 1 and 6
  await goTo(24)
  await expect(page.locator('.light-controls .range-row .n').first()).toHaveText('3.5')                     // the Inspector shows the value at the playhead
  // Curves: the property's band, its two keys; Hold until the key at 48; a drag moves the key at 48 later
  await page.locator('.stage-timeline button', { hasText: 'Curves' }).click()
  const curves = page.locator('[data-testid="curves"]')
  await expect(curves.locator('[data-band] circle')).toHaveCount(2)
  await page.waitForTimeout(500)                                                                             // the viewport drawn again after the timeline's resize
  await page.screenshot({ path: 'node_modules/.e2e/k7c-curves.png' })
  await curves.locator('circle[data-key="48"]').click({ button: 'right' })
  await page.locator('.ctx-menu button', { hasText: 'Hold until this key' }).click()
  await expect.poll(keysOf, { timeout: 10_000 }).toEqual([[0, 1, 'ease'], [48, 6, 'hold']])
  expect(await at(40)).toBe(1)                                                                               // held until 48
  const c = (await curves.locator('circle[data-key="48"]').boundingBox())!
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await page.mouse.down()
  await page.mouse.move(c.x + c.width / 2 + 80, c.y + c.height / 2, { steps: 6 }); await page.mouse.up()
  await expect.poll(async () => (await keysOf())[1][0], { timeout: 10_000 }).toBeGreaterThan(48)            // moved later in time
})

test("Sketches' motion test (RS6c, D197 Q8): a clip from any picture — the sketch picked starts it, the job is no shot's, the clip lands in the Sketches; inside a shot a picture from elsewhere is refused (G4)", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const home = await api<{ id: string }>('POST', '/bin/homes', { path: 'world/sketches' })
  await api('POST', '/groups/move', { items: [{ kind: 'asset', id: pic }], to: home.id })
  // G4: inside a shot the same picture is refused as a start
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Motion ${tag}`, scene: 'new' })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const rec = { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: pic, width: 832, height: 480, frames: 9, fps: 16, prompt_text: `mood ${tag}` }
  const env0 = env()
  const refused = await fetch(`http://127.0.0.1:${env0.port}/jobs`, { method: 'POST', headers: { 'X-Loom-Token': env0.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipe: rec, stage: false, origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } }) })
  expect(refused.status).toBe(422)
  expect((await refused.json()).detail).toContain('For a shot')   // D259: or a picture given to the shot from the Bin
  // the motion test in the Sketches
  await openShell(page, 'world/sketches')
  const col = page.locator('[data-testid="world-sketches"]')
  await page.locator(`.w-tile[data-id="${pic}"]`).click()
  await col.locator('.w-sketch-what button', { hasText: 'Motion test' }).click()
  await expect(col.locator('[data-testid="sketch-motion"]')).toBeVisible()
  await expect(col.locator('.slots .slot').first().locator('img')).toBeVisible()                            // the sketch picked is the start
  await col.locator('[data-testid="sketch-motion"] textarea').first().fill(`a slow push-in ${tag}`)
  // RS6i (B13): Wan's experts — the preset's split shown, the author's split and Lightning off on the low expert ride the recipe
  const motion = col.locator('[data-testid="sketch-motion"]')
  await expect(motion.getByLabel(`the experts' split`)).toHaveAttribute('placeholder', '2')
  await motion.getByLabel(`the experts' split`).fill('3')
  await motion.getByLabel('Lightning on the low expert').uncheck()
  await expect(motion.getByRole('button', { name: `back to the preset's` })).toBeVisible()
  await expect(motion.locator('[data-decl-label="i2v.split"] [data-help]')).toHaveAttribute('title', /^Wan 2\.2 runs two experts/)   // K1f: I2V's declarations
  await expect(motion.locator('[data-decl-label="i2v.preset"]')).toBeVisible()
  await motion.screenshot({ path: 'node_modules/.e2e/k1f-clip-panel.png' })
  // D198: a LoRA slot on Wan, on the low expert
  const slot1 = motion.getByLabel('video LoRA slot 1')
  const loraId = await slot1.locator('option:not([value=""]):not([disabled])').first().getAttribute('value')
  expect(loraId).toBeTruthy()
  await slot1.selectOption(loraId!)
  await motion.getByLabel('video LoRA strength 1').fill('0.6')
  await motion.getByRole('group', { name: 'video LoRA expert 1' }).getByRole('button', { name: 'low' }).click()
  await expect(motion.getByLabel('video LoRA slot 2')).toBeVisible()                                         // the next free slot
  const before = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  await col.locator('.w-foot button.primary', { hasText: /^Animate/ }).click()
  type JobLite = { id: string; status: string; recipe: { kind: string; start_asset?: string; split?: number; lora_low?: boolean; lora_high?: boolean; loras?: { model_id: string; strength: number; expert: string | null }[] }; origin: { surface?: string } | null; result: { asset_ids?: string[]; compiled?: { loras?: { expert: string }[] } } | null }
  const jobOf = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => !before.has(j.id) && j.recipe.kind === 'i2v')
  await expect.poll(async () => (await jobOf())?.status, { timeout: 60_000 }).toBe('done')
  const job = (await jobOf())!
  expect(job.recipe.start_asset).toBe(pic)
  expect([job.recipe.split, job.recipe.lora_low, job.recipe.lora_high ?? null]).toEqual([3, false, null])     // RS6i: only what was changed
  expect(job.recipe.loras).toEqual([{ model_id: loraId, strength: 0.6, expert: 'low' }])                     // D198: the slot on its expert …
  expect(job.result?.compiled?.loras?.map((l) => l.expert)).toEqual(['low'])                                 // … and the graph ran it there
  expect(job.origin?.surface).not.toBe('for_shot')                                                           // no shot's take
  await expect.poll(async () => (await api<{ path: string }>('GET', `/bin/things/${job.result!.asset_ids![0]}`)).path, { timeout: 10_000 }).toBe('world/sketches')
})

test("a take's composition (RS6a, D197 PG12): a shot made by image to video reaches Final — Compose the take ▶ makes its final and composition from the take, and the render becomes the shot's clip", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Take ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `take ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  const take = (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id!
  await openShell(page, `post/${a.shot_id}`)                                                                   // PO0 (D204): the shot's Post
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  type Fin = { id: string; from_clip: string | null; clip_id: string | null; shot_id: string | null; layers: { kind: string }[] }
  const mine = async () => (await api<{ items: Fin[] }>('GET', '/finals')).items.find((f) => f.shot_id === a.shot_id && f.from_clip === take)
  await expect.poll(async () => (await mine())?.layers.map((l) => l.kind) ?? null, { timeout: 15_000 }).toEqual(['footage'])
  const fid = (await mine())!.id
  await expect.poll(async () => (await api<{ layers: { kind: string }[] } | null>('GET', `/finals/${fid}/composition`))?.layers.map((l) => l.kind) ?? null, { timeout: 15_000 }).toEqual(['footage'])
  await expect(page.locator('.final-viewer img.final-frame')).toBeVisible({ timeout: 20_000 })              // the take in the compositor
  // RS6e (P16, A43): delivered at the shot's rate — the scene's 24, RIFE from the take's 16; another rate named in the Output is kept
  await propsTab(page, 'output')                                                             // K9d: the delivery is the Output tab
  await expect(page.locator('[data-delivery]')).toContainText('24 fps (RIFE from 16)')
  await page.locator('select[aria-label="render rate"]').selectOption('25')
  await expect.poll(async () => (await api<{ render: { rate: number | null } }>('GET', `/finals/${fid}`)).render.rate, { timeout: 10_000 }).toBe(25)
  await expect(page.locator('[data-delivery]')).toContainText('25 fps (RIFE from 16)')
  await page.locator('select[aria-label="render rate"]').selectOption('')
  await expect.poll(async () => (await api<{ render: { rate: number | null } }>('GET', `/finals/${fid}`)).render.rate, { timeout: 10_000 }).toBeNull()
  await page.locator('[data-testid="post-shot"] .s-foot button.primary', { hasText: /^Render the finished shot/ }).click()
  await expect.poll(async () => (await api<{ clip_id: string | null }>('GET', `/finals/${fid}/composition`)).clip_id, { timeout: 60_000 }).toBeTruthy()
  const rendered = (await api<{ clip_id: string }>('GET', `/finals/${fid}/composition`)).clip_id
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 15_000 }).toBe(rendered)   // the finished shot replaces the take
  // PO1a (D204): the render is no draft (nothing offered); a new take used in Clay is — Bring the new take in ▶ keeps the same Post
  await expect(page.locator('[data-testid="post-draft"]')).not.toHaveAttribute('data-newer', 'true')
  const job2 = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 13, fps: 16, prompt_text: `take two ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1', use: true } } })).jobs[0]
  await expect.poll(async () => (await api<{ items: { id: string; status: string }[] }>('GET', '/jobs')).items.find((j) => j.id === job2.id)?.status, { timeout: 60_000 }).toBe('done')
  const take2 = (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id!
  expect(take2).not.toBe(rendered)
  await openShell(page, `post/${a.shot_id}`)
  await expect(page.locator('[data-testid="post-draft"]')).toHaveAttribute('data-newer', 'true', { timeout: 15_000 })
  await page.locator('[data-testid="post-draft"] button[data-redraft]').click()
  await expect.poll(async () => (await api<{ from_clip: string | null; frames: number }>('GET', `/finals/${fid}`)).from_clip, { timeout: 15_000 }).toBe(take2)
  expect((await api<{ frames: number }>('GET', `/finals/${fid}`)).frames).toBe(13)
  expect((await api<{ items: Fin[] }>('GET', '/finals')).items.filter((f) => f.shot_id === a.shot_id)).toHaveLength(1)      // one Post per shot
  await expect(page.locator('[data-testid="post-draft"]')).not.toHaveAttribute('data-newer', 'true')
  await expect(page.locator('.final-viewer .counter')).toHaveText(/\/ 12/)                                            // the viewer at the new length
  // PO2b (D204, S2): layers by hand — an adjustment layer above the picked one, then a black solid above that (the new one is picked)
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  const n0 = await lanes.count()
  await page.locator('[data-testid="post-strip"] button[data-add-layer]').click()
  await page.locator('.ctx-menu button', { hasText: /^Adjustment layer/ }).click()
  await expect(lanes).toHaveCount(n0 + 1, { timeout: 15_000 })
  await expect(lanes.first().locator('.lane-name')).toHaveText('Adjustment Layer 1')
  await page.locator('[data-testid="post-strip"] button[data-add-layer]').click()
  await page.locator('.ctx-menu .item.sub', { hasText: 'Solid' }).hover()
  await page.locator('.ctx-menu button', { hasText: /^Black$/ }).click()
  await expect(lanes).toHaveCount(n0 + 2, { timeout: 15_000 })
  await expect(lanes.first().locator('.lane-name')).toHaveText('Black solid')
  await expect(page.locator('[data-testid="post-inspector"]')).toContainText('Black solid')                       // picked once made
  // PO2c (D204, S4): the picture against the same frame without the picked layer — a wipe, side by side, the difference; again: off
  const tb = page.locator('.final-transport')
  await tb.locator('button[title^="Wipe"]').click()
  await expect(page.locator('.final-viewer img.compare-b[data-compare="wipe"]')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.final-viewer .wipe-handle')).toBeVisible()
  await tb.locator('button[title^="Side by side"]').click()
  await expect(page.locator('.final-viewer .compare-side img')).toHaveCount(2)
  await expect(page.locator('.final-viewer .compare-side')).toContainText('with Black solid')
  await tb.locator('button[title^="Difference"]').click()
  await expect(page.locator('.final-viewer img.compare-b[data-compare="diff"]')).toBeVisible()
  await tb.locator('button[title^="Difference"]').click()
  await expect(page.locator('.final-viewer img.compare-b')).toHaveCount(0)
  // PO2d (D204, S5): snapshots — one kept before the new draft came in, one kept by hand; restoring the earlier brings the composition back
  // as it was then (the two hand layers not in it yet), the one there now kept first
  const snaps = page.locator('[data-testid="post-snapshots"] li[data-snapshot]')
  await expect(snaps).toHaveCount(1)
  await expect(snaps.first()).toContainText('before the new draft came in')
  await page.locator('[data-testid="post-snapshots"] button[data-keep-snapshot]').click()
  await expect(snaps).toHaveCount(2)
  await expect(snaps.first()).toContainText('kept by hand')
  await snaps.nth(1).locator('button', { hasText: 'Restore…' }).click()
  await page.locator('.modal.ask button.primary', { hasText: 'Restore' }).click()
  await expect(lanes).toHaveCount(n0, { timeout: 15_000 })
  await expect(snaps).toHaveCount(3)
  await expect(snaps.first()).toContainText('before restoring an earlier one')
  // PO3 (D206): Detail over everything below — the form says the Post grows to the detail size; run, the Post is that size (a snapshot
  // before), the step lands on top
  await lanes.last().locator('.lane-name').click()
  const insp = page.locator('[data-testid="post-inspector"]')
  await insp.locator('.layer-editor .segmented button', { hasText: 'Passes' }).click()
  await insp.locator('.segmented[data-scope] button', { hasText: 'everything below' }).click()
  await insp.locator('.pass-tile[data-pass="detail"]').click()
  await expect(insp.locator('.detail-line')).toHaveAttribute('data-grows', 'true')
  await expect(insp.locator('.detail-line')).toContainText('1216×704')
  await insp.locator('.verbs button[title^="Run the pass"]').click()
  await expect.poll(async () => (await api<{ items: { kind: string; status: string; recipe: { preset?: string } }[] }>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass' && j.recipe.preset === 'detail')?.status, { timeout: 90_000 }).toBe('done')
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"] .lane-name')).toContainText('Detail', { timeout: 15_000 })
  await propsTab(page, 'output')                                                             // K9d (D217): the Post's size is the Output tab
  await expect(page.locator('[data-post-size]')).toContainText('1216×704')
  await expect(snaps.filter({ hasText: 'before the Post grew to 1216×704 for Detail' })).toHaveCount(1)
  await propsTab(page, 'layer')                                                              // K9d: back to the layer (the same pick keeps the tab picked by hand)
  // PO4a (D207): Repair over everything below — the area drawn on the frame (a box shown over it), the words, run; the step lands on top
  await lanes.last().locator('.lane-name').click()
  if (!(await insp.locator('.layer-editor').count())) await lanes.last().locator('.lane-name').click()   // a picked lane's name unpicks it
  await insp.locator('.layer-editor .segmented button', { hasText: 'Passes' }).click()
  await insp.locator('.segmented[data-scope] button', { hasText: 'everything below' }).click()
  await insp.locator('.pass-tile[data-pass="repair"]').click()
  await expect(insp.locator('.repair-line')).toContainText('none yet')
  await insp.locator('.repair-line button[data-draw-area]').click()
  const fb = (await page.locator('.final-viewer img.final-frame').boundingBox())!
  await page.mouse.move(fb.x + fb.width / 2 - 60, fb.y + fb.height / 2 - 40); await page.mouse.down()
  await page.mouse.move(fb.x + fb.width / 2 + 60, fb.y + fb.height / 2 + 40, { steps: 6 }); await page.mouse.up()
  await expect(insp.locator('.repair-line')).toHaveAttribute('data-repair-area', /^\d+,\d+,\d+,\d+$/)
  await expect(page.locator('.final-viewer svg[data-repair-box] rect')).toHaveCount(1)
  await insp.locator(`input[aria-label="the pass's words"]`).fill('a plain cobbled street')
  await insp.locator('.verbs button[title^="Run the pass"]').click()
  await expect.poll(async () => (await api<{ items: { kind: string; status: string; recipe: { preset?: string; area?: number[] } }[] }>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass' && j.recipe.preset === 'repair')?.status, { timeout: 90_000 }).toBe('done')
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"] .lane-name').first()).toContainText('Repair', { timeout: 15_000 })
  // PO5b (D208): Face over everything below — the person picked by a click on their head (the fake read walks one person from 30 % to 50 % of
  // the width, the head at 15 % of the height), a marker on the frame; run: the pose read, the head batch, the step lands on top as Face
  await lanes.last().locator('.lane-name').click()
  if (!(await insp.locator('.layer-editor').count())) await lanes.last().locator('.lane-name').click()
  await insp.locator('.layer-editor .segmented button', { hasText: 'Passes' }).click()
  await insp.locator('.segmented[data-scope] button', { hasText: 'everything below' }).click()
  await insp.locator('.pass-tile[data-pass="face"]').click()
  await expect(insp.locator('.face-line')).toContainText('none yet')
  await expect(insp.locator('.pass-tile[data-pass="lipsync"]')).toBeDisabled()                        // PO5c (D218): no line laid on the lanes yet
  await expect(insp.locator('.pass-tile[data-pass="lipsync"]')).toHaveAttribute('title', /none is laid yet/)
  await insp.locator('.face-line button[data-pick-person]').click()
  const fm = /frame (\d+) \/ (\d+)/.exec(await page.locator('.final-transport').innerText())!
  const fr = Number(fm[1]), lastFr = Number(fm[2])
  const ib = (await page.locator('.final-viewer img.final-frame').boundingBox())!
  const sc = Math.min(ib.width / 1216, ib.height / 704), pw = 1216 * sc, ph = 704 * sc
  await page.mouse.click(ib.x + (ib.width - pw) / 2 + pw * (0.3 + (0.2 * fr) / Math.max(1, lastFr)), ib.y + (ib.height - ph) / 2 + ph * 0.15)
  await expect(insp.locator('.face-line [data-face-pick]')).toHaveAttribute('data-face-pick', new RegExp(`^\\d+,\\d+,${fr}$`))
  await expect(page.locator('.final-viewer svg[data-face-marker="here"] circle')).toHaveCount(1)
  await insp.locator('.verbs button[title^="Run the pass"]').click()
  type FJ = { items: { kind: string; status: string; error?: string | null; recipe: { preset?: string; step?: { stage: string } } }[] }
  await expect.poll(async () => (await api<FJ>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass' && j.recipe.preset === 'face' && j.recipe.step?.stage === 'read')?.status, { timeout: 90_000 }).toBe('done')
  await expect.poll(async () => (await api<FJ>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass' && j.recipe.preset === 'face' && j.recipe.step?.stage === 'head')?.status, { timeout: 90_000 }).toBe('done')
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"] .lane-name').first()).toContainText('Face', { timeout: 15_000 })
  // PO1c (D205) → D263: Draft's Takes (was Process › Takes) lists the shot's own takes (the two made for it and the render), the one in use
  // marked; Use on the first makes it the shot's clip, and Post offers it as the draft; the header has no version picker
  await openShell(page, `clay/shot/${a.shot_id}/draft`)
  await propsTab(page, 'takes')
  const takes = page.locator('[data-testid="shot-takes"]')
  await expect(takes.locator('.clip-item')).toHaveCount(3, { timeout: 15_000 })
  await expect(takes.locator('.clip-item[data-in-use="true"]')).toHaveAttribute('data-take', take2)
  await expect(takes.locator('.clip-item').first()).toHaveAttribute('data-take', take2)                               // newest first
  await expect(page.locator('[data-testid="clay-shot-header"] .w-head-row').first().locator('button')).toHaveCount(1)  // the shot ▾ only
  await takes.locator(`.clip-item[data-take="${take}"] button[data-use]`).click()
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 10_000 }).toBe(take)
  await expect(takes.locator('.clip-item[data-in-use="true"]')).toHaveAttribute('data-take', take)
  await openShell(page, `post/${a.shot_id}`)
  await expect(page.locator('[data-testid="post-draft"]')).toHaveAttribute('data-newer', 'true', { timeout: 15_000 })
  await expect(page.locator('[data-testid="post-older"]')).toHaveCount(0)                                              // one final: nothing older
})
test("Lip-sync over everything below (PO5c-1, D218): a character's line laid on the lanes — the Lip-sync tile opens, the form names the speaker, the person is picked; run: the pose read, the talking head for the line, the head batch, a Lip-sync step on top that keeps its speaker", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Lips ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `lips ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  // Mara's line voiced on the fake runner
  const img = await freePicture()
  const prof = await api<{ id: string }>('POST', '/story/profiles', { name: `Mara ${tag}`, cls: 'character', hero_asset_id: img, appearance: 'a courier in a grey coat' })
  const voice = await api<{ id: string }>('POST', '/story/voices', { name: `Lips voice ${tag}`, voice: 'af_heart' })
  const talk = await api<{ id: string; revision: number }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `Talk ${tag}` })
  await api('PATCH', `/story/flow/nodes/${talk.id}`, { revision: talk.revision, lines: [{ speaker: prof.id, text: 'Over here.', audio_asset_id: null, audio_text: null }] })
  type JobLite = { id: string; status: string }
  const tts = await api<{ job_ids: string[] }>('POST', `/story/flow/nodes/${talk.id}/lines/0/voice`, { voice_id: voice.id })
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === tts.job_ids[0])?.status, { timeout: 60_000 }).toBe('done')
  const cue = (await api<{ nodes: { id: string; lines: { audio_asset_id: string | null }[] }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === talk.id)!.lines[0].audio_asset_id!
  // the Post from the take, the line laid on its lane at 0.1 s
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  type Fin = { id: string; shot_id: string | null; processing: { preset: string; speaker?: string | null }[] }
  const mine = async () => (await api<{ items: Fin[] }>('GET', '/finals')).items.find((f) => f.shot_id === a.shot_id)
  await expect.poll(async () => (await mine())?.id ?? null, { timeout: 15_000 }).toBeTruthy()
  const fid = (await mine())!.id
  await expect.poll(async () => (await api<{ layers: unknown[] } | null>('GET', `/finals/${fid}/composition`))?.layers.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(0)
  const laid = await api<{ audio: { speaker: string | null }[] }>('POST', `/finals/${fid}/composition/audio`, { asset_id: cue, layer_id: null, node_id: talk.id, index: 0, t: 0.1 })
  expect(laid.audio.map((x) => x.speaker)).toEqual([prof.id])
  await expect.poll(async () => (await api<{ audio: unknown[] }>('GET', `/finals/${fid}/composition`)).audio.length, { timeout: 10_000 }).toBe(1)
  await page.reload()                                                                       // laid through the API: the page reads the composition again
  await expect(page.locator('.frame.ui2')).toBeVisible()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.and(page.locator('.audio'))).toHaveCount(1, { timeout: 15_000 })
  await lanes.and(page.locator(':not(.audio)')).last().locator('.lane-name').click()
  const insp = page.locator('[data-testid="post-inspector"]')
  await insp.locator('.layer-editor .segmented button', { hasText: 'Passes' }).click()
  await insp.locator('.segmented[data-scope] button', { hasText: 'everything below' }).click()
  await expect(insp.locator('.pass-tile[data-pass="lipsync"]')).toBeEnabled()
  await insp.locator('.pass-tile[data-pass="lipsync"]').click()
  await expect(insp.locator('.speaker-line')).toHaveAttribute('data-speaker', prof.id)
  await expect(insp.locator('.speaker-line select')).toContainText(`Mara ${tag} · 1 line`)
  await expect(insp.locator('.pass-mouth button[aria-pressed="true"]')).toHaveText('talking head')   // AE4d's switch: the talking head by default
  await insp.locator('.verbs button[title^="Run the pass"]').click()                         // nobody picked yet: said, nothing queued
  await expect(page.locator('.toast', { hasText: 'Pick the person first: Lip-sync' })).toBeVisible()
  await insp.locator('.face-line button[data-pick-person]').click()
  const fm = /frame (\d+) \/ (\d+)/.exec(await page.locator('.final-transport').innerText())!
  const fr = Number(fm[1]), lastFr = Number(fm[2])
  const ib = (await page.locator('.final-viewer img.final-frame').boundingBox())!
  const sc = Math.min(ib.width / 832, ib.height / 480), pw = 832 * sc, ph = 480 * sc
  await page.mouse.click(ib.x + (ib.width - pw) / 2 + pw * (0.3 + (0.2 * fr) / Math.max(1, lastFr)), ib.y + (ib.height - ph) / 2 + ph * 0.15)
  await expect(insp.locator('.face-line [data-face-pick]')).toHaveAttribute('data-face-pick', new RegExp(`^\\d+,\\d+,${fr}$`))
  await expect(page.locator('.final-viewer svg[data-face-marker="here"] circle')).toHaveCount(1)
  await insp.locator('.verbs button[title^="Run the pass"]').click()
  type FJ = { items: { kind: string; status: string; error?: string | null; recipe: { preset?: string; speaker?: string | null; final_id?: string; step?: { stage: string } } }[] }
  const stage = async (s: string) => (await api<FJ>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass' && j.recipe.final_id === fid && j.recipe.preset === 'lipsync' && j.recipe.step?.stage === s)
  await expect.poll(async () => (await stage('read'))?.status, { timeout: 90_000 }).toBe('done')
  expect((await stage('read'))!.recipe.speaker).toBe(prof.id)
  await expect.poll(async () => (await stage('face_video'))?.status, { timeout: 90_000 }).toBe('done')
  await expect.poll(async () => (await stage('head'))?.status, { timeout: 90_000 }).toBe('done')
  await expect.poll(async () => (await mine())?.processing.find((p) => p.preset === 'lipsync')?.speaker ?? null, { timeout: 30_000 }).toBe(prof.id)
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"] .lane-name').first()).toContainText('Lip-sync', { timeout: 15_000 })
  // PO5c-2 (D218): Make it a graph — the Lip-sync step becomes a node of the Post graph, its speaker (by name) and mouth kept; its Inspector
  // names the lines it reads: the shot's, at Clay's places
  const draft = page.locator('[data-testid="post-draft"]')
  await draft.locator('button', { hasText: 'Make it a graph' }).click()
  await page.locator('.modal.ask button', { hasText: 'Make it a graph' }).click()
  await expect(draft).toHaveAttribute('data-graph', 'true', { timeout: 20_000 })
  const pid = (await api<{ versions: { post_graph_id: string | null }[] }>('GET', `/story/shots/${a.shot_id}`)).versions[0].post_graph_id!
  const pg = await api<{ nodes: { id: string; kind: string; props: Record<string, unknown> }[] }>('GET', `/graphs/${pid}`)
  const lipsNode = pg.nodes.find((n) => n.kind === 'video_pass')!
  expect(lipsNode.props).toMatchObject({ preset: 'lipsync', speaker: `Mara ${tag}` })
  await page.locator('[data-testid="post-views"] button[data-view="graph"]').click()
  await page.locator(`.d-item[data-id="${lipsNode.id}"]`).click()
  const props = page.locator('[data-testid="draft-props"]')
  await expect(props.locator('[data-prop="preset"]')).toHaveValue('lipsync')
  await expect(props.locator('[data-prop="speaker"]')).toHaveValue(`Mara ${tag}`)
  await expect(props.locator('[data-prop-label="speaker"]')).toContainText('the lines of')
})
test("the Frames bench (FB0, D221 · D222): from Post's layer menu, the stack from the footage down opens on the bench (a queued render) — the strip of every frame, a frame picked, a range dragged, the onion skin; written back as a Post step named Frames; the footage alone opens at once and is written back as its take", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Bench ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `bench ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  type Fin = { id: string; shot_id: string | null; processing: { id: string; preset: string }[]; layers: { id: string; source: string | null; takes: { id: string; preset: string }[] }[] }
  const mine = async () => (await api<{ items: Fin[] }>('GET', '/finals')).items.find((f) => f.shot_id === a.shot_id)
  await expect.poll(async () => (await mine())?.id ?? null, { timeout: 15_000 }).toBeTruthy()
  const fid = (await mine())!.id
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.first()).toBeVisible({ timeout: 20_000 })
  const openIn = async (which: RegExp) => {
    await lanes.last().locator('.lane-name').click({ button: 'right' })
    await page.locator('.ctx-menu .item.sub', { hasText: 'Open in Frames' }).hover()
    await page.locator('.ctx-menu button', { hasText: which }).click()
  }
  // the stack from the footage down: a queued render, then the bench
  await openIn(/everything from here down/)
  await expect(page.locator('[data-testid="frames-layer"]')).toBeVisible()
  await expect(page.locator('.tab[data-layer="frames"]')).toHaveClass(/active/)
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 60_000 })
  const thumbs = page.locator('[data-testid="frames-strip"] .fr-thumb')
  await expect(thumbs).toHaveCount(9)
  await thumbs.nth(3).click()
  await expect(page.locator('[data-testid="frames-counter"]')).toContainText('frame 3 / 8')
  const b2 = (await thumbs.nth(2).boundingBox())!, b5 = (await thumbs.nth(5).boundingBox())!
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2); await page.mouse.down()
  await page.mouse.move(b5.x + b5.width / 2, b5.y + b5.height / 2, { steps: 8 }); await page.mouse.up()
  await expect(page.locator('.fr-range')).toHaveAttribute('data-range', '2-5')
  await expect(page.locator('[data-testid="frames-strip"] .fr-thumb.in-range')).toHaveCount(4)
  await page.locator('[data-testid="frames-transport"] button[title^="Onion skin"]').click()
  await expect(page.locator('[data-testid="frames-view"] .fr-onion')).toHaveCount(2)                 // frame 2: one before, one after
  await expect(page.locator('[data-testid="frames-edits"]')).toContainText('none yet')
  await page.locator('[data-testid="frames-session"] button', { hasText: 'Write back' }).click()
  await expect(page.locator('.toast', { hasText: 'Written back as a step of the Post' })).toBeVisible()
  await expect.poll(async () => (await mine())!.processing.map((p) => p.preset), { timeout: 10_000 }).toContain('frames')
  await page.locator('.tab[data-layer="post"]').click()
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane .lane-name', { hasText: 'Processed · Frames' })).toHaveCount(1, { timeout: 20_000 })
  // the footage alone: ready at once, written back as its take
  await openIn(/this layer only/)
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-testid="frames-sessions"] .fr-session')).toHaveCount(2)
  await page.locator('[data-testid="frames-session"] button', { hasText: 'Write back' }).click()
  await expect(page.locator('.toast', { hasText: 'Written back as a take of the layer' })).toBeVisible()
  await expect.poll(async () => { const l = (await mine())!.layers.find((x) => x.takes.some((t) => t.preset === 'frames')); return l ? l.source === l.takes.find((t) => t.preset === 'frames')!.id : false }, { timeout: 10_000 }).toBe(true)
})
test("paint and clone on the Frames bench (FB1, D222 · FQ3): a brush stroke drawn on the frame is an entry of the edit list; a clone over a range reads one frame held; an entry switched off and one removed; written back as the layer's take", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Paint ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `paint ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  type Fin = { id: string; shot_id: string | null; layers: { id: string; source: string | null; takes: { id: string; preset: string }[] }[] }
  const mine = async () => (await api<{ items: Fin[] }>('GET', '/finals')).items.find((f) => f.shot_id === a.shot_id)
  await expect.poll(async () => (await mine())?.id ?? null, { timeout: 15_000 }).toBeTruthy()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.first()).toBeVisible({ timeout: 20_000 })
  await lanes.last().locator('.lane-name').click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Open in Frames' }).hover()
  await page.locator('.ctx-menu button', { hasText: /this layer only/ }).click()
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  const tool = page.locator('[data-testid="frames-tool"]')
  const edits = page.locator('[data-testid="frames-edits"] .fr-edit')
  const draw = async () => {
    const b = (await page.locator('[data-testid="frames-draw"]').boundingBox())!
    await page.mouse.move(b.x + b.width * 0.4, b.y + b.height * 0.4); await page.mouse.down()
    await page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.5, { steps: 10 }); await page.mouse.up()
  }
  // a brush stroke on frame 2
  await page.locator('[data-testid="frames-strip"] .fr-thumb').nth(2).click()
  await tool.locator('button[title^="Brush"]').click()
  await expect(tool).toHaveAttribute('data-tool', 'brush')
  await expect(tool.locator('[data-lasts]')).toHaveAttribute('data-lasts', '2-2')
  await draw()
  await expect(edits).toHaveCount(1, { timeout: 15_000 })
  await expect(edits.first()).toHaveAttribute('data-kind', 'brush')
  await expect(edits.first()).toContainText('Brush · frame 2')
  // a clone over the range 3–5, every frame reading frame 1
  const thumbs = page.locator('[data-testid="frames-strip"] .fr-thumb')
  const b3 = (await thumbs.nth(3).boundingBox())!, b5 = (await thumbs.nth(5).boundingBox())!
  await page.mouse.move(b3.x + b3.width / 2, b3.y + b3.height / 2); await page.mouse.down()
  await page.mouse.move(b5.x + b5.width / 2, b5.y + b5.height / 2, { steps: 8 }); await page.mouse.up()
  await tool.locator('button[title^="Clone"]').click()
  await tool.locator('select[aria-label="clone from"]').selectOption('frame')
  await tool.locator('input[aria-label="clone frames"]').fill('1')
  await expect(tool.locator('[data-lasts]')).toHaveAttribute('data-lasts', '3-5')
  const before = await page.locator('[data-testid="frames-view"] img.fr-frame').getAttribute('src')
  await draw()
  await expect(edits).toHaveCount(2, { timeout: 15_000 })
  await expect(edits.nth(1)).toContainText('Clone · 3–5')
  await expect(page.locator('[data-testid="frames-view"] img.fr-frame')).not.toHaveAttribute('src', before!)   // the frame shown fetched again (two strokes in one second too)
  // the brush switched off, the clone removed
  await edits.first().locator('input[type="checkbox"]').click()                                   // controlled: it turns off when the server answers
  await expect(edits.first()).toHaveClass(/off/, { timeout: 15_000 })
  await edits.nth(1).locator('button[aria-label="Remove the edit"]').click()
  await expect(edits).toHaveCount(1, { timeout: 15_000 })
  // written back: the layer's take
  await page.locator('[data-testid="frames-session"] button', { hasText: 'Write back' }).click()
  await expect(page.locator('.toast', { hasText: 'Written back as a take of the layer' })).toBeVisible()
  await expect.poll(async () => (await mine())!.layers.some((l) => l.takes.some((t) => t.preset === 'frames' && t.id === l.source)), { timeout: 10_000 }).toBe(true)
})
test("the frames themselves on the Frames bench (FB2, D222): frame 1 held over 3–5 (the strip marks them), 6–7 slipped two frames later, frame 1 dropped and filled from the strip's right-click — entries of the list, the hold switched off; written back as the layer's take", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Retime ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `retime ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  type Fin = { id: string; shot_id: string | null; layers: { id: string; source: string | null; takes: { id: string; preset: string }[] }[] }
  const mine = async () => (await api<{ items: Fin[] }>('GET', '/finals')).items.find((f) => f.shot_id === a.shot_id)
  await expect.poll(async () => (await mine())?.id ?? null, { timeout: 15_000 }).toBeTruthy()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.first()).toBeVisible({ timeout: 20_000 })
  await lanes.last().locator('.lane-name').click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Open in Frames' }).hover()
  await page.locator('.ctx-menu button', { hasText: /this layer only/ }).click()
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  const thumbs = page.locator('[data-testid="frames-strip"] .fr-thumb')
  const ops = page.locator('[data-testid="frames-ops"]')
  const edits = page.locator('[data-testid="frames-edits"] .fr-edit')
  const pick = async (x: number, y: number) => {
    const bx = (await thumbs.nth(x).boundingBox())!, by = (await thumbs.nth(y).boundingBox())!
    await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down()
    await page.mouse.move(by.x + by.width / 2, by.y + by.height / 2, { steps: 6 }); await page.mouse.up()
  }
  // frame 1 held over 3–5
  await pick(3, 5)
  await expect(ops.locator('[data-acts]')).toHaveAttribute('data-acts', '3-5')
  await ops.locator('input[aria-label="the frame held"]').fill('1')
  await ops.locator('button', { hasText: 'Hold' }).click()
  await expect(edits).toHaveCount(1, { timeout: 15_000 })
  await expect(edits.first()).toContainText('Hold · 3–5 (frame 1)')
  await expect(page.locator('[data-testid="frames-strip"] .fr-thumb.edited')).toHaveCount(3)
  // 6–7 slipped two frames later: they show 4–5
  await pick(6, 7)
  await ops.locator('input[aria-label="frames slipped"]').fill('2')
  await expect(ops).toContainText('reads 4–5')
  await ops.locator('button', { hasText: 'Slip' }).click()
  await expect(edits).toHaveCount(2, { timeout: 15_000 })
  await expect(edits.nth(1)).toContainText('Replace · 6–7 (from 4)')
  // frame 1 dropped from the strip's right-click
  await thumbs.nth(1).click()
  await thumbs.nth(1).click({ button: 'right' })
  await page.locator('.ctx-menu button', { hasText: 'Drop the range and fill it' }).click()
  await expect(edits).toHaveCount(3, { timeout: 15_000 })
  await expect(edits.nth(2)).toContainText('Drop · frame 1 (filled)')
  // the hold switched off: 3–5 no longer marked
  await edits.first().locator('input[type="checkbox"]').click()
  await expect(edits.first()).toHaveClass(/off/, { timeout: 15_000 })
  await expect(page.locator('[data-testid="frames-strip"] .fr-thumb.edited')).toHaveCount(3)          // 1, 6, 7
  await page.locator('[data-testid="frames-session"] button', { hasText: 'Write back' }).click()
  await expect(page.locator('.toast', { hasText: 'Written back as a take of the layer' })).toBeVisible()
  await expect.poll(async () => (await mine())!.layers.some((l) => l.takes.some((t) => t.preset === 'frames' && t.id === l.source)), { timeout: 10_000 }).toBe(true)
})
test("a frame in Edit and back (FB3, D222): Open frame 2 in Edit — an Edit document of the frame with its neighbours hidden beside it; Put back into Frames — the bench on frame 2 again, a Picture entry of the list; opened again, the same document", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `EditBack ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `editback ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.first()).toBeVisible({ timeout: 20_000 })
  await lanes.last().locator('.lane-name').click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Open in Frames' }).hover()
  await page.locator('.ctx-menu button', { hasText: /this layer only/ }).click()
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  await page.locator('[data-testid="frames-strip"] .fr-thumb').nth(2).click()
  await page.locator('[data-testid="frames-ops"] button', { hasText: 'Open frame 2 in Edit' }).click()
  await expect(page.locator('[data-testid="world-edit"] .edit-canvas')).toBeVisible({ timeout: 90_000 })
  await expect(page.locator('.layer-row')).toHaveCount(3, { timeout: 20_000 })                          // the frame and its two neighbours
  type Ed = { getState: () => { doc: { id: string; meta: { frames?: { frame: number } } } | null } }
  const docId = await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().doc?.id)
  expect(await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().doc?.meta.frames?.frame)).toBe(2)
  await page.locator('[data-testid="world-edit"] button', { hasText: 'Put back into Frames (frame 2)' }).click()
  await expect(page.locator('[data-testid="frames-layer"]')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-testid="frames-counter"]')).toContainText('frame 2 / 8')
  const edits = page.locator('[data-testid="frames-edits"] .fr-edit')
  await expect(edits).toHaveCount(1)
  await expect(edits.first()).toContainText('Picture · frame 2 (from Edit)')
  // opened again: the same document, the work going on
  await page.locator('[data-testid="frames-ops"] button', { hasText: 'Open frame 2 in Edit' }).click()
  await expect(page.locator('[data-testid="world-edit"] .edit-canvas')).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().doc?.id)).toBe(docId)
})
test("make again here (FB4, D222): a region drawn at frame 2 and moved at frame 4, Repair over 2–4 with words — a job in the Queue, the entry of the list with the model until its frames come back, then done; switched off and on; the strip marks the region's keys", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Remake ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `remake ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.first()).toBeVisible({ timeout: 20_000 })
  await lanes.last().locator('.lane-name').click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Open in Frames' }).hover()
  await page.locator('.ctx-menu button', { hasText: /this layer only/ }).click()
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  const thumbs = page.locator('[data-testid="frames-strip"] .fr-thumb')
  const remake = page.locator('[data-testid="frames-remake"]')
  const edits = page.locator('[data-testid="frames-edits"] .fr-edit')
  const box = async (x0: number, y0: number, x1: number, y1: number) => {
    const b = (await page.locator('[data-testid="frames-draw"]').boundingBox())!
    await page.mouse.move(b.x + b.width * x0, b.y + b.height * y0); await page.mouse.down()
    await page.mouse.move(b.x + b.width * x1, b.y + b.height * y1, { steps: 8 }); await page.mouse.up()
  }
  // the region: a box at frame 2, another at frame 4 (the Region tool from the section's Draw)
  await thumbs.nth(2).click()
  await remake.locator('button', { hasText: 'Draw' }).click()
  await expect(page.locator('[data-testid="frames-tool"]')).toHaveAttribute('data-tool', 'region')
  await box(0.2, 0.2, 0.45, 0.6)
  await expect(remake.locator('[data-keys]')).toHaveAttribute('data-keys', '2')
  await thumbs.nth(4).click()
  await expect(page.locator('.fr-region')).toHaveCount(1)                                              // held after its only key
  await box(0.5, 0.3, 0.75, 0.7)
  await expect(remake.locator('[data-keys]')).toHaveAttribute('data-keys', '2,4')
  await expect(page.locator('[data-testid="frames-strip"] .fr-thumb.key')).toHaveCount(2)
  await thumbs.nth(3).click()
  await expect(page.locator('.fr-region')).not.toHaveClass(/keyed/)                                     // between the keys: eased, not a key
  // Repair over 2–4, with words
  const bx = (await thumbs.nth(2).boundingBox())!, by = (await thumbs.nth(4).boundingBox())!
  await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down()
  await page.mouse.move(by.x + by.width / 2, by.y + by.height / 2, { steps: 6 }); await page.mouse.up()
  await expect(remake.locator('[data-acts]')).toHaveAttribute('data-acts', '2-4')
  await remake.locator('select[aria-label="make again with"]').selectOption('repair')
  await remake.locator('input[aria-label="words"]').fill(`a clean wall ${tag}`)
  await remake.locator('button', { hasText: 'Make again' }).click()
  await expect(edits).toHaveCount(1, { timeout: 15_000 })
  await expect(edits.first()).toHaveAttribute('data-kind', 'remake')
  type J = { items: { kind: string; status: string; recipe: { preset?: string; prompt_text?: string; into?: string; area?: number[] } }[] }
  const job = async () => (await api<J>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass' && j.recipe.prompt_text === `a clean wall ${tag}`)
  await expect.poll(async () => (await job())?.recipe.into ?? '', { timeout: 15_000 }).toMatch(/^frames\/frs_[0-9a-f]{8}\/runs\/edt_[0-9a-f]{8}\/res$/)
  expect((await job())!.recipe.area!.length).toBe(4)
  await expect(edits.first()).toContainText('Made again · 2–4 (Repair · done)', { timeout: 120_000 })
  await expect(page.locator('[data-testid="frames-strip"] .fr-thumb.edited')).toHaveCount(3)
  // switched off and on again
  await edits.first().locator('input[type="checkbox"]').click()
  await expect(edits.first()).toHaveClass(/off/, { timeout: 15_000 })
  await edits.first().locator('input[type="checkbox"]').click()
  await expect(edits.first()).not.toHaveClass(/off/, { timeout: 15_000 })
})

test("the mouth chart in World (FB5-2, D222 FQ5): a character's Bin picture picked as its mouth close-up and another as the A I shape from the right-click's Use in the mouth chart ›; the slots show them; Make in Edit opens the close-up in World's Edit with the AI tab on Fill and the shape's words", async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  const src = await freePicture()
  const [hero, close, ah] = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src, src, src] })).ids
  await api('POST', '/groups/move', { items: [hero, close, ah].map((id) => ({ kind: 'asset', id })), to: null })   // on no page: the version takes them, not copies
  const prof = await api<{ id: string }>('POST', '/story/profiles', { name: `Nora ${tag}`, cls: 'character', hero_asset_id: hero })
  await api('POST', `/story/profiles/${prof.id}/versions/v1/add`, { asset_ids: [close, ah], role: 'candidate' })
  await openShell(page, `world/character/${prof.id}/v1`)
  const chart = page.locator('[data-testid="world-mouth"]')
  await expect(chart).toHaveAttribute('data-done', '0', { timeout: 15_000 })
  await expect(chart.locator('.w-mouth-slot[data-slot="rest"]')).toContainText('needs the close-up')
  const pick = async (id: string, label: string) => {
    await page.locator(`[data-testid="world-bin"] .w-tile[data-id="${id}"]`).click({ button: 'right' })
    await page.locator('.ctx-menu .item.sub', { hasText: 'Use in the mouth chart' }).hover()
    await page.locator('.ctx-menu .ctx-menu button.item', { hasText: label }).click()
    await page.locator('[data-testid="world-inspector"] button', { hasText: /^Back to Nora/ }).click()             // the pick showed the picture: back to her
  }
  await pick(close, 'The mouth close-up')
  await expect(chart).toHaveAttribute('data-done', '1', { timeout: 10_000 })
  await expect(page.locator(`[data-testid="world-bin"] .w-tile[data-id="${close}"] .w-badge`)).toHaveText('◎')
  await pick(ah, 'Mouth: A I')
  await expect(chart).toHaveAttribute('data-done', '2', { timeout: 10_000 })
  type Ver = { versions: { id: string; mouth: Record<string, string> }[] }
  expect((await api<Ver>('GET', `/story/profiles/${prof.id}`)).versions[0].mouth).toEqual({ closeup: close, AI: ah })
  // an empty shape: Make in Edit opens the close-up in World's Edit
  await chart.locator('.w-mouth-slot[data-slot="O"] button', { hasText: 'Make in Edit' }).click()
  await expect(page.locator('[data-testid="world-edit"] .edit-canvas, .edit-canvas').first()).toBeVisible({ timeout: 60_000 })
})

test("the words on the frames (FB5-1, D222 FQ4): a voiced line laid on the lanes shows under the Frames bench's Lip-sync; Place the words — a job in the Queue, the words under the strip with the waveform; a word's start dragged a frame earlier, marked as placed by hand", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Words ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 33, fps: 16, prompt_text: `words ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  const prof = await api<{ id: string }>('POST', '/story/profiles', { name: `Nora ${tag}`, cls: 'character' })
  const voice = await api<{ id: string }>('POST', '/story/voices', { name: `Words voice ${tag}`, voice: 'af_heart' })
  const talk = await api<{ id: string; revision: number }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `Talk ${tag}` })
  await api('PATCH', `/story/flow/nodes/${talk.id}`, { revision: talk.revision, lines: [{ speaker: prof.id, text: 'Wait I know', audio_asset_id: null, audio_text: null }] })
  type JobLite = { id: string; status: string }
  const tts = await api<{ job_ids: string[] }>('POST', `/story/flow/nodes/${talk.id}/lines/0/voice`, { voice_id: voice.id })
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === tts.job_ids[0])?.status, { timeout: 60_000 }).toBe('done')
  const cue = (await api<{ nodes: { id: string; lines: { audio_asset_id: string | null }[] }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === talk.id)!.lines[0].audio_asset_id!
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  type Fin = { id: string; shot_id: string | null }
  const mine = async () => (await api<{ items: Fin[] }>('GET', '/finals')).items.find((f) => f.shot_id === a.shot_id)
  await expect.poll(async () => (await mine())?.id ?? null, { timeout: 15_000 }).toBeTruthy()
  const fid = (await mine())!.id
  await expect.poll(async () => (await api<{ layers: unknown[] } | null>('GET', `/finals/${fid}/composition`))?.layers.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(0)
  await api('POST', `/finals/${fid}/composition/audio`, { asset_id: cue, layer_id: null, node_id: talk.id, index: 0, t: 0.25 })
  await page.reload()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.and(page.locator('.audio'))).toHaveCount(1, { timeout: 15_000 })
  await lanes.and(page.locator(':not(.audio)')).last().locator('.lane-name').click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Open in Frames' }).hover()
  await page.locator('.ctx-menu button', { hasText: /this layer only/ }).click()
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  const lip = page.locator('[data-testid="frames-lip"]')
  await expect(lip.locator('select[aria-label="the line"]')).toContainText('Wait I know', { timeout: 15_000 })
  await expect(lip.locator('[data-placed]')).toHaveAttribute('data-placed', '0')
  await lip.locator('[data-testid="words-rack-toggle"]').click()                                       // D238: the aligner's rack
  await expect(lip.locator('[data-testid="words-rack"] [data-field="bias_ms"] input')).toHaveValue('65')
  await lip.locator('[data-testid="words-rack-toggle"]').click()
  await expect(page.locator('[data-testid="frames-strip"] .fr-col')).toHaveCount(33)                    // the lanes under the frames
  await lip.locator('button', { hasText: 'Place the words' }).click()
  const first = page.locator('[data-testid="frames-strip"] .fr-word.first')
  await expect(first).toHaveCount(3, { timeout: 30_000 })
  await expect(lip.locator('[data-placed]')).toHaveAttribute('data-placed', '3')
  expect(await first.evaluateAll((els) => els.map((e) => e.getAttribute('data-word')))).toEqual(['Wait', 'I', 'know'])
  await expect.poll(async () => page.locator('[data-testid="frames-strip"] .fr-wave span').evaluateAll((els) => els.some((e) => parseFloat((e as HTMLElement).style.height) > 50))).toBe(true)
  // 'know' starts a frame earlier: its first frame dragged onto the frame before
  const know = page.locator('[data-testid="frames-strip"] .fr-word.first[data-word="know"]')
  const col = Number(await know.locator('xpath=..').getAttribute('data-col'))
  const from = (await know.boundingBox())!, to = (await page.locator(`[data-testid="frames-strip"] .fr-col[data-col="${col - 1}"] .fr-word`).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 }); await page.mouse.up()
  await expect(page.locator(`[data-testid="frames-strip"] .fr-col[data-col="${col - 1}"] .fr-word`)).toHaveAttribute('data-word', 'know', { timeout: 15_000 })
  await expect(page.locator(`[data-testid="frames-strip"] .fr-col[data-col="${col - 1}"] .fr-word`)).toHaveClass(/hand/)
})

test("the mouth lane and its three ways (FB5-3, FB5-4, D223): the words placed, the mouth proposed from them, O set on a range from the palette, the lane slipped a frame later; the head's region drawn; the mouth over 0–8 made by pasting the chart, by the head following the lane, and by LatentSync — each an entry of the list, done", async ({ page }) => {
  test.setTimeout(240_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Mouth ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${a.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${a.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 33, fps: 16, prompt_text: `mouth ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })
  type V = { versions: { clip_id: string | null }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  // Nora, her chart (the close-up, A I, O — pictures of the Bin), her line voiced and laid
  const src = await freePicture()
  const [hero, close, ah, oh] = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src, src, src, src] })).ids
  await api('POST', '/groups/move', { items: [hero, close, ah, oh].map((id) => ({ kind: 'asset', id })), to: null })
  const prof = await api<{ id: string }>('POST', '/story/profiles', { name: `Nora ${tag}`, cls: 'character', hero_asset_id: hero })
  for (const [key, id] of [['closeup', close], ['AI', ah], ['O', oh]]) await api('PUT', `/story/profiles/${prof.id}/versions/v1/mouth`, { key, asset_id: id })
  const voice = await api<{ id: string }>('POST', '/story/voices', { name: `Mouth voice ${tag}`, voice: 'af_heart' })
  const talk = await api<{ id: string; revision: number }>('POST', '/story/flow/nodes', { type: 'dialogue', title: `Talk ${tag}` })
  await api('PATCH', `/story/flow/nodes/${talk.id}`, { revision: talk.revision, lines: [{ speaker: prof.id, text: 'Oh I know', audio_asset_id: null, audio_text: null }] })
  type JobLite = { id: string; status: string }
  const tts = await api<{ job_ids: string[] }>('POST', `/story/flow/nodes/${talk.id}/lines/0/voice`, { voice_id: voice.id })
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === tts.job_ids[0])?.status, { timeout: 60_000 }).toBe('done')
  const cue = (await api<{ nodes: { id: string; lines: { audio_asset_id: string | null }[] }[] }>('GET', '/story/flow')).nodes.find((n) => n.id === talk.id)!.lines[0].audio_asset_id!
  await openShell(page, `post/${a.shot_id}`)
  await page.locator('[data-testid="post-shot"] button[data-from-take]').click()
  type Fin = { id: string; shot_id: string | null }
  const mine = async () => (await api<{ items: Fin[] }>('GET', '/finals')).items.find((f) => f.shot_id === a.shot_id)
  await expect.poll(async () => (await mine())?.id ?? null, { timeout: 15_000 }).toBeTruthy()
  const fid = (await mine())!.id
  await expect.poll(async () => (await api<{ layers: unknown[] } | null>('GET', `/finals/${fid}/composition`))?.layers.length ?? 0, { timeout: 15_000 }).toBeGreaterThan(0)
  await api('POST', `/finals/${fid}/composition/audio`, { asset_id: cue, layer_id: null, node_id: talk.id, index: 0, t: 0.25 })
  await page.reload()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.and(page.locator('.audio'))).toHaveCount(1, { timeout: 15_000 })
  await lanes.and(page.locator(':not(.audio)')).last().locator('.lane-name').click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Open in Frames' }).hover()
  await page.locator('.ctx-menu button', { hasText: /this layer only/ }).click()
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  const lip = page.locator('[data-testid="frames-lip"]')
  const strip = page.locator('[data-testid="frames-strip"]')
  await lip.locator('button', { hasText: 'Place the words' }).click()
  await expect(strip.locator('.fr-word.first')).toHaveCount(3, { timeout: 30_000 })
  await expect(lip).toContainText('of 9 shapes')                                                   // her chart rides on the line
  // the mouth proposed from the words, O set on 0–1 from the palette, the lane slipped a frame later
  await lip.locator('button', { hasText: 'Propose' }).click()
  await expect(strip.locator('.fr-mouth[data-shape]')).not.toHaveCount(0, { timeout: 10_000 })
  const thumbs = strip.locator('.fr-thumb')
  const bx = (await thumbs.nth(0).boundingBox())!, by = (await thumbs.nth(1).boundingBox())!
  await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down()
  await page.mouse.move(by.x + by.width / 2, by.y + by.height / 2, { steps: 4 }); await page.mouse.up()
  await page.locator('[data-testid="frames-shapes"] [data-shape="O"] button').click()
  await expect(strip.locator('.fr-col[data-col="1"] .fr-mouth')).toHaveAttribute('data-shape', 'O', { timeout: 10_000 })
  await lip.getByRole('button', { name: /Slip the mouth a frame later/ }).click()
  await expect(strip.locator('.fr-col[data-col="2"] .fr-mouth')).toHaveAttribute('data-shape', 'O', { timeout: 10_000 })
  await expect(strip.locator('.fr-col[data-col="0"] .fr-mouth')).not.toHaveAttribute('data-shape', /./)
  // the head's region at frame 0, then the mouth over 0–8 three ways
  await thumbs.nth(0).click()
  await page.locator('[data-testid="frames-remake"] button', { hasText: 'Draw' }).click()
  const b = (await page.locator('[data-testid="frames-draw"]').boundingBox())!
  await page.mouse.move(b.x + b.width * 0.42, b.y + b.height * 0.28); await page.mouse.down()       // round the fake engine's person's head (frame 0)
  await page.mouse.move(b.x + b.width * 0.18, b.y + b.height * 0.04, { steps: 8 }); await page.mouse.up()
  await expect(page.locator('[data-testid="frames-remake"] [data-keys]')).toHaveAttribute('data-keys', '0')
  const b0 = (await thumbs.nth(0).boundingBox())!, b1 = (await thumbs.nth(8).boundingBox())!
  await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2); await page.mouse.down()
  await page.mouse.move(b1.x + b1.width / 2, b1.y + b1.height / 2, { steps: 8 }); await page.mouse.up()
  const edits = page.locator('[data-testid="frames-edits"] .fr-edit')
  const way = lip.locator('select[aria-label="the way"]')
  await way.selectOption('2d')
  await lip.locator('button', { hasText: 'Make the mouth' }).click()
  await expect(edits.filter({ hasText: 'Mouth · 0–8 (the chart pasted)' })).toHaveCount(1, { timeout: 30_000 })
  await way.selectOption('lane')
  await lip.locator('button', { hasText: 'Make the mouth' }).click()
  await expect(edits.filter({ hasText: 'the head follows the lane · done' })).toHaveCount(1, { timeout: 90_000 })
  if (env().variant === 'open') await expect(way.locator('option[value="model"]')).toHaveCount(0)        // LatentSync's weights: the full variant only
  else {
    await way.selectOption('model')
    await lip.locator('button', { hasText: 'Make the mouth' }).click()
    await expect(edits.filter({ hasText: 'LatentSync · done' })).toHaveCount(1, { timeout: 90_000 })
  }
  type J = { items: { kind: string; recipe: { face_lane?: (string | null)[] | null; step?: { stage: string } | null } }[] }
  const laneJobs = (await api<J>('GET', '/jobs')).items.filter((j) => j.kind === 'layer_pass' && j.recipe.face_lane)
  expect(laneJobs.some((j) => j.recipe.step?.stage === 'head') && !laneJobs.some((j) => j.recipe.step?.stage === 'face_video')).toBe(true)   // no talking head
})

test("reach (proto04_UI WD4: WF10, WF15, WF26): the command search lists what other places do and goes there; Frames opens a clip itself — a pick in the Dock's Bin; a queue row says what it makes and for which shot", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Reach ${tag}`, scene: 'new' })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  type JobLite = { id: string; status: string; result: { asset_ids?: string[] } }
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `reach ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  const clipAsset = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.asset_ids![0]
  const home = await api<{ id: string }>('POST', '/bin/homes', { path: 'world/sketches' })
  await api('POST', '/groups/move', { items: [{ kind: 'asset', id: clipAsset }], to: home.id })
  // WF26: the queue row — the shot it was made for, what it made, the model; the result's thumbnail
  await openShell(page, 'world/sketches')
  await page.locator('.dock .dock-tabs button', { hasText: 'Queue' }).click()
  const row = page.locator(`.job[data-job="${job.id}"]`)
  await expect(row.locator('.job-what')).toContainText(`Reach ${tag} · a clip`)
  await expect(row.locator('img.job-thumb')).toHaveCount(1)
  // WF15: what World does not reach comes second, and a pick goes there
  await page.locator('input[aria-label="search commands"]').fill('new shot')
  await expect(page.locator('[data-testid="search-elsewhere"]')).toBeVisible()
  const far = page.locator('.cmd-search-list button[data-elsewhere]').first()
  await expect(far).toContainText('→')
  await page.screenshot({ path: 'node_modules/.e2e/wd4-search-elsewhere.png' })
  await page.locator('input[aria-label="search commands"]').press('Escape')
  // WF10: Frames' Open a clip… — the Dock's Bin opens on a pick; the clip's double-click opens its session
  await page.locator('nav.tabs button.tab', { hasText: 'Frames' }).click()
  await page.locator('[data-testid="frames-sessions"] button[aria-label="Open a clip…"]').first().click()   // the header's (the empty state's when no session yet)
  await drawerHome(page, 'world/sketches')
  await page.locator('.dock .bin-bar .segmented button', { hasText: 'clips' }).click(); await drawerListed(page)
  await page.locator(`.dock .bin-grid .w-tile[data-id="${clipAsset}"]`).dblclick()
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('[data-testid="frames-session"]')).toContainText(/a take of the shot|a clip of the Bin/)
})

test("the Frames bench from the Bin and Clay (FB6, D222): a shot's take opened from Clay › Draft › Takes; the same clip right-clicked in its Bin home › Open in Frames opens as that shot's take; a frame held, Write back — a new take of the shot beside the one in use, in the shot's Bin", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  type JobLite = { id: string; status: string; result: { asset_ids?: string[] } }
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Bench ${tag}`, scene: 'new' })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `bench ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  const take = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.asset_ids![0]
  type V = { versions: { clip_id: string | null; takes: { kind: string; id: string }[] }[] }
  await expect.poll(async () => (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id, { timeout: 30_000 }).toBeTruthy()
  const inUse = (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0].clip_id
  // from Clay › Draft › Takes (D263, was Process › Takes): the take's right-click opens it on the bench as the shot's take
  await openShell(page, `clay/shot/${a.shot_id}/draft`)
  await propsTab(page, 'takes')
  const row = page.locator(`[data-testid="shot-takes"] .clip-item[data-take="${inUse}"] .clip-row`)
  await expect(row).toBeVisible({ timeout: 15_000 })
  await contextChoose(page, row, 'Open in Frames')
  await expect(page.locator('[data-testid="frames-session"]')).toContainText('a take of the shot', { timeout: 15_000 })
  await page.goto(`${appUrl()}#bin`)
  const shot = page.locator(`[data-testid="bin-tree"] .b-node[data-path="shots/${a.shot_id}"]`)
  await expect(shot).toContainText(`Bench ${tag}`)
  await shot.locator('.b-open').click()
  const tile = page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${take}"]`)
  await expect(tile).toHaveCount(1)
  await contextChoose(page, tile, 'Open in Frames')
  await expect(page.locator('[data-testid="frames-view"]')).toBeVisible({ timeout: 15_000 })
  const pane = page.locator('[data-testid="frames-session"]')
  await expect(pane).toContainText('a take of the shot')
  await page.locator('[data-testid="frames-strip"] .fr-thumb').nth(3).click()
  await page.locator('[data-testid="frames-ops"] input[aria-label="the frame held"]').fill('1')
  await page.locator('[data-testid="frames-ops"] button', { hasText: 'Hold' }).click()
  await expect(page.locator('[data-testid="frames-edits"] .fr-edit')).toHaveCount(1, { timeout: 15_000 })
  await pane.locator('button', { hasText: 'Write back' }).click()
  await expect(page.locator('.toast', { hasText: 'a new take of the shot, beside the one opened' })).toBeVisible({ timeout: 30_000 })
  await expect(pane.locator('[data-written]')).toContainText('a new take of the shot')
  const v = (await api<V>('GET', `/story/shots/${a.shot_id}`)).versions[0]
  expect(v.clip_id).toBe(inUse)                                                                                  // the take in use kept
  expect(v.takes.filter((t) => t.kind === 'clip').length).toBe(2)                                                // the bench's beside it
})

test("a shot's forms are its own (RS4c, D197 PG9): the Still's words written on the version, another shot opens with its own, the first comes back with them", async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Forms A ${tag}`, scene: 'new' })
  const b = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Forms B ${tag}`, after: a.id, scene: 'new' })
  type V = { settings: { still: { prompt_text: string } | null } | null }
  const kept = async (sid: string) => (await api<{ versions: V[] }>('GET', `/story/shots/${sid}`)).versions[0].settings?.still?.prompt_text ?? null
  await openShell(page, `clay/shot/${a.shot_id}`)
  await expect(page.locator('[data-testid="clay-scene"] canvas').first()).toBeVisible({ timeout: 20_000 })
  await section(page, 'still')
  const words = page.locator('.shot-tab textarea.shot-prompt')
  await words.fill(`a lantern by the gate ${tag}`)
  await expect.poll(() => kept(a.shot_id), { timeout: 10_000 }).toBe(`a lantern by the gate ${tag}`)        // on the version, not the browser
  await page.locator(`.c-rail-shot[data-id="${b.shot_id}"]`).click()
  await expect(page.locator('[data-testid="clay-shot-header"]')).toContainText(`Forms B ${tag}`)
  await section(page, 'still')
  await expect(words).toHaveValue('')                                                                         // the other shot: nothing kept, its words empty
  await page.locator(`.c-rail-shot[data-id="${a.shot_id}"]`).click()
  await expect(page.locator('[data-testid="clay-shot-header"]')).toContainText(`Forms A ${tag}`)
  await section(page, 'still')
  await expect(words).toHaveValue(`a lantern by the gate ${tag}`)                                             // and back: its own
  expect(await kept(b.shot_id)).toBeNull()                                                                     // opening a shot writes nothing
})

test("Copy to other shots (RS7d, D225): a shot's right-click on the rail opens the sheet, its Draft copied into the shot ticked, the report says what came", async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Copy A ${tag}`, scene: 'new' })
  const b = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Copy B ${tag}`, after: a.id, scene: 'new' })
  type V = { draft_graph_id: string | null }
  await api('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, { starter: 'empty' })
  await openShell(page, `clay/shot/${a.shot_id}`)
  await expect(page.locator('[data-testid="clay-shot-header"]')).toContainText(`Copy A ${tag}`, { timeout: 20_000 })
  await contextChoose(page, page.locator(`.c-rail-shot[data-id="${a.shot_id}"]`), 'Copy to other shots…')
  const sheet = page.locator('[data-testid="copy-shots"]')
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('input[data-copy="draft"]')).toBeChecked()                                     // it has a Draft graph
  await expect(sheet.locator(`input[data-shot="${a.shot_id}"]`)).toBeDisabled()                            // the shot copied from
  await sheet.locator('input[data-copy="post"]').uncheck()                                                  // no Post yet: the Draft only
  await expect(page.locator('[data-testid="copy-go"]')).toBeDisabled()                                      // nothing ticked yet
  await sheet.locator(`input[data-shot="${b.shot_id}"]`).check()
  await page.screenshot({ path: 'node_modules/.e2e/rs7d-copy-sheet.png' })
  await page.locator('[data-testid="copy-go"]').click()
  const item = sheet.locator(`[data-testid="copy-report"] li[data-id="${b.shot_id}"]`)
  await expect(item).toHaveAttribute('data-state', 'copied', { timeout: 15_000 })
  await expect(item).toContainText(`the Draft graph from Copy A ${tag}`)
  await page.screenshot({ path: 'node_modules/.e2e/rs7d-copy-report.png' })
  const gid = (await api<{ versions: V[] }>('GET', `/story/shots/${b.shot_id}`)).versions[0].draft_graph_id
  expect(gid).toBeTruthy()                                                                                   // B had none: one made
  expect((await api<{ copied_from: { shot_id: string } | null }>('GET', `/graphs/${gid}`)).copied_from?.shot_id).toBe(a.shot_id)
  await sheet.locator('button', { hasText: 'Done' }).click()
  await expect(sheet).toHaveCount(0)
})

test('Episode (U7a, D157 · proto01_UI2 05 §1): the cut editor in its own layer, the route\'s finals listed beside it — a shot owes its final, a click opens it in Shots at Final', async ({ page }) => {
  test.setTimeout(60_000)
  const tag = Date.now().toString(36)
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Quay ${tag}`, scene: 'new' })
  const name = `Cut ${tag}`
  await api('POST', '/timelines', { name })
  await page.goto(`${appUrl()}#episode`)
  const row = page.locator(`[data-testid="episode-finals"] li[data-id="${a.shot_id}"]`)
  await expect(row).toHaveAttribute('data-final', 'owed')                                          // no final yet: owed, not "not on this route"
  await page.locator('.seq-row', { hasText: name }).click()
  await expect(page.locator('.e-stage .cut-row')).toHaveCount(5)                                   // V2 V1 · A1 A2 A3, inside the layer
  const stage = (await page.locator('.e-stage').boundingBox())!, cut = (await page.locator('.cut-stage').boundingBox())!
  expect(cut.x).toBeGreaterThanOrEqual(stage.x - 1)                                                // not over the left column
  expect(cut.width).toBeLessThanOrEqual(stage.width + 1)
  await row.locator('button').click()
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()                                     // PO0 (D204): the shot in Post
  await expect.poll(() => new URL(page.url()).hash).toBe(`#post/${a.shot_id}`)
})

test('Assemble in Episode (U7b, D157 · proto01_UI2 05 §1, F33, F40): each shot of the route at its final, a shot without one left out and counted; Assemble again keeps the author\'s edit and places only the new final; the clips named after their shots', async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string }
  type JobLite = { id: string; status: string; result: { clip_id?: string } }
  const [a, b, c] = await Promise.all(['Gate', 'Road', 'Pier'].map((t) => api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `${t} ${tag}` })))
  const g = (await api<{ graph: { revision: number; start: string | null; edges: { from: string; port: string; to: string }[] } }>('GET', '/story/flow')).graph
  const start = g.start ?? (await api<{ id: string }>('POST', '/story/flow/nodes', { type: 'start' })).id
  const g2 = (await api<{ graph: { revision: number; edges: { from: string; port: string; to: string }[] } }>('GET', '/story/flow')).graph
  await api('PUT', '/story/flow/graph', { revision: g2.revision, start, edges: [...g2.edges.filter((e) => e.from !== start), { from: start, port: 'out', to: a.id }, { from: a.id, port: 'out', to: b.id }, { from: b.id, port: 'out', to: c.id }] })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const finalFor = async (sid: string) => {                                    // a clip made from the start still: the version's final (one pass)
    const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(sid), width: 832, height: 480, frames: 9, fps: 16, prompt_text: sid }, stage: false,
      origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: sid, version: 'v1', use: true } } })).jobs[0]
    await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
    const sh = await api<{ revision: number }>('GET', `/story/shots/${sid}`)
    await api('PATCH', `/story/shots/${sid}`, { revision: sh.revision, versions: [{ id: 'v1', method: 'start_still' }] })
  }
  await finalFor(a.shot_id)
  await finalFor(b.shot_id)
  await page.goto(`${appUrl()}#episode`)
  await page.locator('[data-testid="episode-layer"] button.primary', { hasText: /^Assemble from the Flow/ }).click()
  const sheet = page.locator('.modal.assemble')
  await expect(sheet.locator('[data-testid="assemble-what"]')).toHaveText(`3 shots on this route · 1 with nothing made yet (left out): Pier ${tag}`)   // F33; K8a: any state is a strip
  const name = `Cut ${tag}`
  await sheet.locator('input#assemble-name').fill(name)
  await sheet.locator('button.primary', { hasText: /^Assemble$/ }).click()
  await expect(page.locator('.e-stage .cut-clip.k-take')).toHaveCount(2)
  type Tracks = { video: { items: { id: number; name: string; speed: number; start: number; media_path: string | null }[] }[] }
  const tl = async () => (await api<{ items: { id: string; name: string; revision: number }[] }>('GET', '/timelines')).items.find((t) => t.name === name)!
  const v1 = async () => (await api<Tracks>('GET', `/timelines/${(await tl()).id}/tracks`)).video[0].items
  expect((await v1()).map((i) => i.name)).toEqual([`Gate ${tag}`, `Road ${tag}`])                                         // F40
  const conform = !!(await api<{ cut?: { conform: boolean } }>('GET', '/capabilities')).cut?.conform                     // U7c: RIFE here (not in CI)
  const conformed = async (n: number) => { if (conform) await expect.poll(async () => (await v1()).filter((i) => (i.media_path ?? '').includes('conform24')).length, { timeout: 60_000 }).toBe(n) }
  await conformed(2)                                                                                                        // the 16 fps takes conformed as they land
  // the author slows the gate; the pier's final lands; Assemble again keeps the gate's speed and places the pier after the road
  const gate = (await v1())[0].id
  await api('POST', `/timelines/${(await tl()).id}/edit`, { revision: (await tl()).revision, steps: [{ id: 'clip.speedDuration', params: { clips: [gate], speed: 50 } }] })
  await finalFor(c.shot_id)
  await page.locator('.seq-row', { hasText: name }).click()
  await propsTab(page, 'strip')                                                              // K9d: the cut's facts and verbs are the Strip tab
  await page.locator('.seq-insp button[title^="Assemble again"]').click()
  await expect(sheet.locator('[data-testid="assemble-what"]')).toHaveText('3 shots on this route')
  await sheet.locator('button.primary', { hasText: /^Assemble again$/ }).click()
  await expect.poll(async () => (await v1()).map((i) => i.name), { timeout: 15_000 }).toEqual([`Gate ${tag}`, `Road ${tag}`, `Pier ${tag}`])
  await conformed(3)
  expect((await v1())[0]).toMatchObject({ id: gate, speed: 0.5 })                                                         // the author's edit kept
})

test('pages in homes (B3, D159 Q2): a page asked for on the album lands in the Sketches; New page… makes a folder of the open home, a thing moved into it stays there, Rename… and Delete the page… (its things go to the home) from its right-click and the grid head', async ({ page }) => {
  const tag = Date.now().toString(36)
  type Node = { id: string; path: string; name: string; page: boolean; total: number; children: Node[] }
  const find = (ns: Node[], f: (n: Node) => boolean): Node | undefined => { for (const n of ns) { if (f(n)) return n; const k = find(n.children, f); if (k) return k } return undefined }
  const treeNow = async () => (await api<{ homes: Node[] }>('GET', '/bin/tree')).homes
  const loose = await api<{ id: string }>('POST', '/groups', { name: `Loose ${tag}`, parent_id: 'album' })   // the album's root holds the homes only
  const sketches = find(await treeNow(), (n) => n.path === 'world/sketches')!
  expect(find(await treeNow(), (n) => n.id === loose.id)).toMatchObject({ page: true, path: `world/sketches/${loose.id}` })
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches')
  const dialog = page.locator('.modal.ask')
  await page.locator('[data-testid="bin-grid"] .w-bin-head button[aria-label="New page…"]').click()
  await dialog.locator('input').fill(`Picks ${tag}`)
  await dialog.locator('button.primary').click()
  await expect.poll(async () => find(await treeNow(), (n) => n.name === `Picks ${tag}`)?.path ?? '').toMatch(/^world\/sketches\/grp_/)
  const picks = find(await treeNow(), (n) => n.name === `Picks ${tag}`)!
  const folder = page.locator(`[data-testid="bin-tree"] .b-node.page[data-path="${picks.path}"]`)
  await expect(folder).toBeVisible()
  await expect(page.locator('[data-testid="bin-grid"] .w-path')).toContainText(`Picks ${tag}`)            // the new page is open
  // a thing moved into it stays in the page (a folder of the Sketches)
  const src = (await api<{ items: AssetLite[] }>('GET', '/assets?folder=all&kind=image&sort=created_asc&limit=1')).items[0]
  const copy = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src.id] })).ids[0]
  await api('POST', '/bin/move', { ids: [copy], to: picks.id })
  await expect(binTiles(page)).toHaveCount(1)
  await expect(folder.locator('.n')).toHaveText('1')
  // Rename… from its right-click
  await folder.click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Rename the page…' }).click()
  await dialog.locator('input').fill(`Best ${tag}`)
  await dialog.locator('button.primary').click()
  await expect(folder.locator('.b-open')).toContainText(`Best ${tag}`)
  // Delete the page… from the grid head: its thing goes to the Sketches, nothing is deleted
  await page.locator('[data-testid="bin-grid"] .w-bin-head button[aria-label="Delete the page…"]').click()
  await expect(dialog).toContainText(`1 thing and the pages inside it go to ${sketches.name}`)
  await dialog.locator('button', { hasText: 'Delete the page' }).click()
  await expect(folder).toHaveCount(0)
  await expect.poll(async () => (await api<{ home_id: string }>('GET', `/bin/things/${copy}`)).home_id).toBe(sketches.id)
  await expect(page.locator('[data-testid="bin-grid"] .w-path')).toHaveText('bin/world/sketches')           // the home is open again
})

test('the Bin (U8, D157 · proto01_UI2 05 §2): a take made for a shot is in its shot\'s home — the tree, the grid, its home and roles in the Inspector, Tag…, Open its shot ▸; the Dock\'s drawer in World shows the homes', async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  type JobLite = { id: string; status: string; result: { asset_ids?: string[] } }
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Quay ${tag}`, scene: 'new' })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `quay ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  const take = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.asset_ids![0]
  await page.goto(`${appUrl()}#bin`)
  const shot = page.locator(`[data-testid="bin-tree"] .b-node[data-path="shots/${a.shot_id}"]`)
  await expect(shot).toContainText(`Quay ${tag}`)
  await shot.locator('.b-open').click()
  const tile = page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${take}"]`)
  await expect(tile).toHaveCount(1)
  await expect(page.locator('[data-testid="bin-grid"] .w-path')).toHaveText(`bin/shots/Quay ${tag}`)
  await tile.dblclick()                                                                                       // U8b: seen large, Esc closes it
  await expect(page.locator('[data-testid="bin-loupe"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-testid="bin-loupe"]')).toHaveCount(0)
  await tile.click()
  const insp = page.locator('[data-testid="bin-inspector"]')
  await expect(insp).toContainText(`shots/Quay ${tag}`)                                                      // D205: the shot's own home                                                   // its home, by its names
  await expect(insp).toContainText('clip')                                                                    // its role: the shot's clip
  await insp.locator('button', { hasText: 'Tag…' }).click()
  await page.locator('.modal.ask input').fill(`quay, ${tag}`)
  await page.locator('.modal.ask button.primary').click()
  await expect.poll(async () => (await api<AssetLite & { tags: string[] }>('GET', `/assets/${take}`)).tags, { timeout: 10_000 }).toEqual(['quay', tag])
  await insp.locator('button', { hasText: 'Open its shot ▸' }).click()
  await expect(page.locator('[data-testid="shots-layer"]')).toBeVisible()
  await expect.poll(() => new URL(page.url()).hash, { timeout: 10_000 }).toContain(`#shots/${a.shot_id}`)            // once the shots are read
  // the drawer: World's Dock offers the Bin with the homes in place of the old places
  await page.goto(`${appUrl()}#world`)
  await page.locator('.dock .dock-tabs button', { hasText: 'Bin' }).click()
  const homes = page.locator('[data-testid="bin-drawer-homes"]')
  await expect(homes).toContainText('Shots')
  await homes.locator(`.b-node[data-path="shots/${a.shot_id}"] .b-open`).click()
  await expect(page.locator(`.dock .bin-grid [data-id="${take}"]`)).toHaveCount(1)
})

test("the Bin holds up (B0, D159 · proto01_UI2 11 R2–R6): a home of 262 things draws only the rows in view and reads its next page at the end; Move to… of the hero asks, naming the role, and the version lets go of it; a deleted character's home says so and gives its things to the Sketches", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const img = await freePicture(tag)                                                                     // RS6c: a free picture of its own
  const [hero, cand] = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [img, img] })).ids
  await api('POST', '/bin/homes', { path: 'world/sketches' })
  const mara = await api<{ id: string }>('POST', '/story/profiles', { name: `Mara ${tag}`, cls: 'character', hero_asset_id: hero })
  type Node = { id: string; path: string; children: Node[] }
  const find = (ns: Node[], path: string): Node | undefined => ns.map((n) => (n.path === path ? n : find(n.children, path))).find(Boolean)
  const vpath = `world/character/${mara.id}/v1`
  const vh = find((await api<{ homes: Node[] }>('GET', '/bin/tree')).homes, vpath)!
  const many = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: Array(260).fill(cand) })).ids    // 260 events at once
  await api('POST', '/groups/move', { items: [cand, ...many].map((id) => ({ kind: 'asset', id })), to: vh.id })
  await page.goto(`${appUrl()}#bin`)
  await page.locator('[data-testid="bin-tree"] .b-node[data-path="world/character"] .b-chev').click()          // Characters unfolded
  const node = page.locator(`[data-testid="bin-tree"] .b-node[data-path="world/character/${mara.id}"]`)
  await node.locator('.b-open').click()                                                                     // her home: v1 below it
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('262')
  const tiles = page.locator('[data-testid="bin-grid"] .w-tile')
  await expect(tiles.first()).toBeVisible()
  expect(await tiles.count()).toBeLessThan(120)                                                              // only the rows in view
  const grid = page.locator('[data-testid="bin-grid"] .b-grid')
  await expect.poll(async () => {                                                                           // to the end: the next page comes
    await grid.evaluate((el) => { el.scrollTop = el.scrollHeight })
    return page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${hero}"]`).count()
  }, { timeout: 15_000 }).toBe(1)
  expect(await tiles.count()).toBeLessThan(120)
  // Move to… of the hero asks first, naming the role; the version lets go of it
  await page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${hero}"]`).click()
  await page.locator('[data-testid="bin-inspector"] button', { hasText: 'Move to…' }).click()
  await page.locator('.ctx-menu button.item', { hasText: 'Sketches' }).click()
  await expect(page.locator('.modal.ask')).toContainText('the hero')
  await page.locator('.modal.ask button', { hasText: 'Move' }).click()
  await expect.poll(async () => (await api<{ versions: { hero_asset_id: string | null }[] }>('GET', `/story/profiles/${mara.id}`)).versions[0].hero_asset_id, { timeout: 10_000 }).toBeNull()
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('261')
  // deleted, her home says so and gives its things to the Sketches
  await api('DELETE', `/story/profiles/${mara.id}`)
  await expect(node).toContainText('deleted')
  await node.locator('.b-open').click()
  await expect(page.locator('[data-testid="bin-gone"]')).toContainText(`Mara ${tag} was deleted`)
  await page.locator('[data-testid="bin-gone"] button', { hasText: 'Give its things to the Sketches' }).click()
  await expect(node).toHaveCount(0)
  await expect(page.locator('[data-testid="bin-grid"] .w-path')).toHaveText('bin/world/sketches')
})

/** A 1×1 PNG to bring in from the disk. */
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test("one Bin (B1, D159 · proto01_UI2 11 §3): two selected and tagged at once; the keys move, show large and pin; two pinned side by side; the hero's Inspector says who uses it; Import… lands in the open home; the drawer in World offers the verbs of where you are", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const img = await freePicture(tag)                                                                     // RS6c: a free picture of its own
  const [hero, a1, a2] = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [img, img, img] })).ids
  const lia = await api<{ id: string }>('POST', '/story/profiles', { name: `Lia ${tag}`, cls: 'character', hero_asset_id: hero })
  type Node = { id: string; path: string; children: Node[] }
  const find = (ns: Node[], path: string): Node | undefined => ns.map((n) => (n.path === path ? n : find(n.children, path))).find(Boolean)
  const vh = find((await api<{ homes: Node[] }>('GET', '/bin/tree')).homes, `world/character/${lia.id}/v1`)!
  await api('POST', '/groups/move', { items: [a1, a2].map((id) => ({ kind: 'asset', id })), to: vh.id })
  await page.goto(`${appUrl()}#bin`)
  await page.locator('[data-testid="bin-tree"] .b-node[data-path="world/character"] .b-chev').click()
  await page.locator(`[data-testid="bin-tree"] .b-node[data-path="world/character/${lia.id}"] .b-open`).click()
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('3')
  const tile = (id: string) => page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${id}"]`)
  const insp = page.locator('[data-testid="bin-inspector"]')
  // two selected, tagged at once
  await tile(a1).click()
  await tile(a2).click({ modifiers: ['Control'] })
  await expect(page.locator('[data-testid="bin-selected"]')).toContainText('2 selected')
  await expect(insp).toContainText('2 selected')
  await insp.locator('button', { hasText: 'Tag…' }).click()
  await page.locator('.modal.ask input').fill(`dusk-${tag}`)
  await page.locator('.modal.ask button.primary').click()
  for (const id of [a1, a2]) await expect.poll(async () => (await api<{ tags: string[] }>('GET', `/assets/${id}`)).tags, { timeout: 10_000 }).toContain(`dusk-${tag}`)
  // the keys: Space shows it large, → the next, Esc closes; C pins
  await tile(a2).click()
  await page.keyboard.press('Space')
  const loupe = page.locator('[data-testid="bin-loupe"]')
  await expect(loupe).toBeVisible()
  const at = await loupe.locator('.facts').innerText()
  await page.keyboard.press(/^\s*3 \/ 3/.test(at) ? 'ArrowLeft' : 'ArrowRight')                       // three made in one second stand in the order of their ids: the last has no next
  await expect.poll(() => loupe.locator('.facts').innerText()).not.toBe(at)
  await page.keyboard.press('Escape')
  await expect(loupe).toHaveCount(0)
  await tile(a1).click()
  await page.keyboard.press('c')
  await tile(a2).click()
  await page.keyboard.press('c')
  await expect(tile(a1).locator('.b-pin')).toHaveText('A')
  await page.locator('[data-testid="bin-grid"] button', { hasText: 'Compare 2' }).click()
  const compare = page.locator('[data-testid="bin-compare"]')
  await expect(compare.locator('.cell')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(compare).toHaveCount(0)
  // the hero's Inspector: what uses it
  await tile(hero).click()
  await expect(insp.locator('[data-testid="bin-uses"]')).toContainText(`Lia ${tag} v1`)
  await expect(insp.locator('[data-testid="bin-uses"]')).toContainText('the hero')
  // Import… lands in the open home
  const file = join(tmpdir(), `bin-import-${tag}.png`)
  writeFileSync(file, PNG_1PX)
  await page.locator('[data-testid="bin-grid"] .w-bin-head button[aria-label="Import…"], [data-testid="bin-grid"] .w-bin-head button[title^="Import…"]').first().click()
  await page.locator('.modal.ask input').fill(file)
  await page.locator('.modal.ask button.primary').click()
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('4')
  const brought = (await api<{ items: AssetLite[] }>('GET', '/assets?folder=all&sort=created_desc&limit=1')).items[0].id
  expect((await api<{ path: string }>('GET', `/bin/things/${brought}`)).path).toBe(`world/character/${lia.id}/v1`)
  // the drawer in World: the same Bin — where the layer was (Lia's home, the pins) — the verbs of where you are first
  await page.goto(`${appUrl()}#world`)
  await page.locator('.dock .dock-tabs button', { hasText: 'Bin' }).click()
  await expect(page.locator(`[data-testid="bin-drawer-homes"] .b-node.active[data-path="world/character/${lia.id}"]`)).toBeVisible()
  await expect(page.locator(`.dock .bin-grid [data-id="${a1}"] .b-pin`)).toHaveText('A')
  await page.locator(`.dock .bin-grid [data-id="${a1}"]`).click({ button: 'right' })
  await expect(page.locator('.ctx-menu button.item').first()).toContainText('Use as a reference (Make)')
  await expect(page.locator('.ctx-menu')).toContainText('Tag…')
  await page.keyboard.press('Escape')
})

/** Half a second of silence as a 16-bit mono WAV at 24 kHz (a sound to bring in). */
function silentWav(seconds: number): Buffer {
  const rate = 24000, n = Math.round(rate * seconds), data = n * 2
  const b = Buffer.alloc(44 + data)
  b.write('RIFF', 0); b.writeUInt32LE(36 + data, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data, 40)
  return b
}

test("Episode's Sound (U8b, D157 · proto01_UI2 05 §1): a sound brought in is in Episode's Sound — a line's voice is not — and its + places it on Music at the playhead", async ({ page }) => {
  test.setTimeout(60_000)
  const tag = Date.now().toString(36)
  const wav = join(tmpdir(), `loom2-e2e-sound-${tag}.wav`)
  writeFileSync(wav, silentWav(0.5))
  const sound = (await api<{ items: { id: string; kind: string }[] }>('POST', '/assets/import', { paths: [wav] })).items[0]
  expect(sound.kind).toBe('audio')
  const name = `Sound cut ${tag}`
  const tl = await api<{ id: string }>('POST', '/timelines', { name })
  await page.goto(`${appUrl()}#episode`)
  await page.locator('.seq-row', { hasText: name }).click()
  const place = page.locator(`[data-testid="episode-sounds"] button[aria-label="place sound ${sound.id}"]`)
  await expect(place).toBeEnabled()
  await place.click()
  type Tracks = { audio: { items: { asset_id: string | null }[] }[] }
  await expect.poll(async () => (await api<Tracks>('GET', `/timelines/${tl.id}/tracks`)).audio[1].items.map((i) => i.asset_id), { timeout: 10_000 }).toEqual([sound.id])   // A2, Music
})

test("the animation workshop (D182, C2b): the Library's Animations tiles; a downloaded clip opened on the animation bench, a correction over it, Make it mine, Save, Save as…, New animation…, Rename and Remove (Clay)", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  type Anim = { id: string; name: string; frames: number; keys: { frame: number; correction?: boolean; pose: { joints: Record<string, number[]> } | null }[]; source: { file_id: string | null; clip: string | null; licence: string | null }; thumb_asset_id: string | null }
  const anims = async () => api<{ items: Anim[]; library: Anim[] }>('GET', '/stages/animations')
  const before = new Set((await anims()).items.map((x) => x.id))                                           // another scenario's animations stay out of the count
  const made = async () => (await anims()).items.filter((x) => !before.has(x.id))
  const tiles0 = (await anims()).items.length + (await anims()).library.filter((x) => !before.has(x.id)).length
  await openShell(page, 'clay/library/animation')
  const grid = page.locator('[data-testid="clay-animations"]')
  await expect(grid).toBeVisible()
  await expect(grid.locator('.c-anim-file')).toHaveCount(1)                                               // the e2e tree's starter folder: the test rig
  await grid.locator('.c-anim-file button', { hasText: 'test_rig' }).click()
  await expect(grid.locator('.c-tile.clip')).toHaveCount(2, { timeout: 20_000 })
  // a downloaded clip on the bench: a figure plays it as its one block, the range its frames
  await grid.locator('.c-tile.clip', { hasText: 'Walk_RM' }).click()
  await expect(page.locator('[data-testid="clay-animation-bench"] canvas').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-testid="bench-chip"]')).toContainText('Animation: Walk_RM')
  await expect(page.locator('[data-testid="clay-animation-header"]')).toContainText('downloaded')
  type Doc = { id: string; purpose: string; range: { end: number }; objects: { id: string; kind: string }[]; tracks: Record<string, { source: { kind: string; clip: string }; start: number; length: number }[]>; keyframes: { objects: Record<string, { frame: number; correction?: boolean }[]> } }
  const bench = async () => (await api<{ items: Doc[] }>('GET', '/stages?purpose=animation')).items[0]
  await expect.poll(async () => Object.values((await bench())?.tracks ?? {})[0]?.length ?? 0, { timeout: 20_000 }).toBe(1)
  const b0 = await bench()
  const fig = b0.objects.find((o) => o.kind === 'mannequin')!
  expect([b0.tracks[fig.id][0].source.clip, b0.tracks[fig.id][0].start, b0.range.end]).toEqual(['Walk_RM', 0, 24])
  expect((await api<{ items: Doc[] }>('GET', '/stages')).items.map((x) => x.id)).not.toContain(b0.id)        // out of the pickers
  // a correction over it at frame 12: the pose editor's joint field on the figure as it is at the playhead
  const row = page.locator(`.outl-row[data-id="${fig.id}"]`)
  if (!(await row.evaluate((r) => r.classList.contains('active')))) await row.click()                       // selected by the bench already; a click would toggle it off
  const tl = page.locator('.stage-col')
  await tl.locator('input[aria-label="frame"]').fill('12'); await tl.locator('input[aria-label="frame"]').press('Enter')
  await tl.locator('button', { hasText: /^Pose Figure/ }).first().click()
  const left = page.locator('[data-testid="clay-library"]')
  await left.locator('select:has(option[value="head"])').first().selectOption('head')
  const ins = left.locator('.kv', { hasText: /x · y · z/ }).first().locator('input')
  await ins.nth(1).fill('30'); await ins.nth(1).press('Tab')
  await expect.poll(async () => (await bench()).keyframes.objects[fig.id]?.find((k) => k.frame === 12)?.correction ?? null, { timeout: 10_000 }).toBe(true)
  await tl.locator('button', { hasText: /^Done posing/ }).first().click()
  // Make it mine: a copy of the author's with the clip's file and licence; the bench now plays the copy; its thumbnail arrives
  await page.locator('[data-testid="clay-animation-header"] button', { hasText: 'Make it mine' }).click()
  await expect.poll(async () => (await made()).map((x) => x.name), { timeout: 15_000 }).toEqual(['Walk_RM'])
  const mine = (await made())[0]
  expect([mine.source.clip, mine.frames]).toEqual(['Walk_RM', 25]); expect(mine.source.licence).toMatch(/^CC0/)        // the file's licence as the motion library records it
  expect(mine.keys.some((k) => k.frame === 12 && k.pose?.joints.head?.[1] === 30)).toBe(true)                // the correction is in the copy
  await expect(page.locator('[data-testid="clay-animation-header"]')).not.toContainText('downloaded')
  await expect.poll(async () => (await made())[0].thumb_asset_id, { timeout: 30_000 }).not.toBeNull()
  // Save: the range cut to 12 frames, written over the animation
  const rangeEnd = tl.locator('.range-field input').nth(1)
  await rangeEnd.fill('11'); await rangeEnd.dispatchEvent('change')
  await page.locator('[data-testid="clay-animation-header"] button', { hasText: /^Save$/ }).click()
  await expect.poll(async () => (await made())[0].frames, { timeout: 15_000 }).toBe(12)
  // Save as…: a second animation of the project's
  await page.locator('[data-testid="clay-animation-header"] button', { hasText: 'Save as…' }).click()
  const dialog = page.locator('.modal.ask')
  await dialog.locator('input').fill(`Short walk ${tag}`); await dialog.locator('button.primary').click()
  await expect.poll(async () => (await made()).map((x) => x.name).sort(), { timeout: 15_000 }).toEqual([`Short walk ${tag}`, 'Walk_RM'])
  await expect(page.locator('[data-testid="clay-animation-header"]')).toContainText(`Short walk ${tag}`)
  // back to the tiles; New animation… lands on the bench standing still; Rename and Remove from a tile
  await page.locator('[data-testid="clay-animation-header"] button', { hasText: /^Back$/ }).click()
  await expect(grid.locator('.c-tile[data-anim]')).toHaveCount(tiles0 + 2)
  await grid.locator('h4 button', { hasText: 'New animation…' }).click()
  await dialog.locator('input').fill(`Nod ${tag}`); await dialog.locator('button.primary').click()
  await dialog.locator('input').fill('2'); await dialog.locator('button.primary').click()
  await expect(page.locator('[data-testid="clay-animation-bench"] canvas').first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => (await anims()).items.find((x) => x.name === `Nod ${tag}`)?.frames ?? 0, { timeout: 15_000 }).toBe(48)
  await expect(page.locator('[data-testid="bench-chip"]')).toContainText(`Animation: Nod ${tag}`)
  await page.locator('[data-testid="clay-animation-header"] button', { hasText: /^Back$/ }).click()
  const nod = grid.locator('.c-tile[data-anim]', { hasText: `Nod ${tag}` })
  await nod.click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Rename…' }).click()
  await dialog.locator('input').fill(`Nod twice ${tag}`); await dialog.locator('button.primary').click()
  await expect(grid.locator('.c-tile[data-anim]', { hasText: `Nod twice ${tag}` })).toBeVisible()
  await grid.locator('.c-tile[data-anim]', { hasText: `Nod twice ${tag}` }).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Remove' }).click()
  await dialog.locator('button.danger').click()                                                              // a dangerous ask: its OK is the red one
  await expect.poll(async () => (await made()).map((x) => x.name).sort(), { timeout: 15_000 }).toEqual([`Short walk ${tag}`, 'Walk_RM'])
  await page.screenshot({ path: 'node_modules/.e2e/c2b-animations.png' })
})

test('shells only (D183, C2c): a scene\'s Figures ＋ lists characters and no dummy, a character\'s figure says its shell is owed and why; the animation bench starts on the dummy and Try it on puts a character on it, kept on the animation; a joint dragged on the skeleton bench\'s 3D pane is placed by hand and Reset clears it; a try (D228) places nothing; the Hands view\'s wrist on the shell is placed by hand and reset from its menu; the Shell bench paints, removes faces and switches the weighting (D231) (Clay)', async ({ page }) => {
  test.setTimeout(150_000)
  await clayShot(page, `Shells ${Date.now().toString(36)}`)
  await libAdd(page, 'blocks', 'block')                                                   // RS8: the preset room retired
  await expect(page.locator('.stage-empty')).toHaveCount(0)
  // the library's Characters: the Cast's characters, no adult or child preset (PW1, D272)
  const lib = page.locator('[data-testid="assemble"]')
  await lib.locator('.lib-sources button[data-source="characters"]').click()
  await expect(lib.locator('.lib-shelf button.preset-icon[aria-label^="Adult"]')).toHaveCount(0)
  await expect(lib.locator('.lib-shelf button.preset-icon[aria-label^="Child"]')).toHaveCount(0)
  const who = await addCharacter(page)
  await expect(page.locator('.outl-row.active .name')).toHaveText(who.name)
  await expect(page.locator('[data-testid="figure-shell"]')).toContainText('owed: needs its A-pose picture')      // no shell: a ghost until one lands
  // the animation bench: the dummy, then a character tried on — kept on the animation
  await openShell(page, 'clay/library/animation')
  const grid = page.locator('[data-testid="clay-animations"]')
  const dialog = page.locator('.modal.ask')
  await grid.locator('h4 button', { hasText: 'New animation…' }).click()
  const tag = Date.now().toString(36)
  await dialog.locator('input').fill(`Bow ${tag}`); await dialog.locator('button.primary').click()
  await dialog.locator('input').fill('1'); await dialog.locator('button.primary').click()
  await expect(page.locator('[data-testid="clay-animation-bench"] canvas').first()).toBeVisible({ timeout: 30_000 })
  const header = page.locator('[data-testid="clay-animation-header"]')
  await expect(header.locator('button[aria-label^="Try it on"]')).toHaveAttribute('aria-label', 'Try it on · the dummy')
  type Doc = { purpose: string; objects: { kind: string; profile_id: string | null }[] }
  const benchFigure = async () => (await api<{ items: Doc[] }>('GET', '/stages?purpose=animation')).items[0]?.objects.find((o) => o.kind === 'mannequin') ?? null
  await expect.poll(async () => (await benchFigure())?.profile_id ?? null).toBeNull()
  await header.locator('button[aria-label^="Try it on"]').click()
  await page.locator('.ctx-menu button.item', { hasText: who.name }).click()
  await expect.poll(async () => (await benchFigure())?.profile_id ?? null, { timeout: 10_000 }).toBe(who.id)
  await expect(header.locator('button[aria-label^="Try it on"]')).toHaveAttribute('aria-label', `Try it on · ${who.name}`)
  type Anim = { name: string; try_on: string | null }
  await expect.poll(async () => (await api<{ items: Anim[] }>('GET', '/stages/animations')).items.find((x) => x.name === `Bow ${tag}`)?.try_on ?? null, { timeout: 10_000 }).toBe(who.id)
  // the skeleton bench's 3D pane: the left elbow (the nearer one: the side view looks from the figure's left) dragged a little is placed by hand; Reset puts it back — on an A-pose (the bench needs
  // the picture), its body fitted by itself (D161) and its shell queued by the fit (D183) and landed on the fake engine
  const img = await freePicture(tag)                                                                     // its own picture: the fit (and which elbow is nearer) the same every run
  await api('PUT', `/story/profiles/${who.id}/versions/v1/anim-ref`, { side: 'front', asset_id: img })
  type Ver = { versions: { body_fit_from: string | null; shell_asset_id: string | null }[] }
  await expect.poll(async () => (await api<Ver>('GET', `/story/profiles/${who.id}`)).versions[0].body_fit_from, { timeout: 60_000 }).toBeTruthy()
  await expect.poll(async () => (await api<Ver>('GET', `/story/profiles/${who.id}`)).versions[0].shell_asset_id, { timeout: 60_000 }).toBeTruthy()   // the shell followed the fit
  await openLibrary(page, 'character', who.id)
  await clayTab(page, 'Skeleton')                                                                       // D190 → RS1: Clay's Skeleton part
  const bench = page.locator('.skel-bench')
  await expect(bench).toBeVisible()
  await bench.locator('.tools button', { hasText: /^side$/ }).click()
  type Hook = { __loom2SkeletonBench?: { screen: (key: string) => [number, number] | null } }
  const elbow = () => page.evaluate(() => (window as unknown as Hook).__loom2SkeletonBench?.screen('l_elbow') ?? null)
  let was = ''                                                                                           // the side view settled (its camera fitted, the shell landed): the
  await expect.poll(async () => { const p = JSON.stringify(await elbow()); const same = p !== 'null' && p === was; was = p; return same },   // elbow where it stays — under a full
    { timeout: 15_000, intervals: [400] }).toBe(true)                                                     // run's load the first position read was stale and the drag missed it
  const at = (await elbow())!
  await page.mouse.move(at[0], at[1]); await page.mouse.down(); await page.mouse.move(at[0] + 24, at[1] + 6, { steps: 8 }); await page.mouse.up()
  type Prof = { versions: { body: { joint_offsets?: Record<string, number[]> } | null }[] }
  const offsets = async () => (await api<Prof>('GET', `/story/profiles/${who.id}`)).versions[0].body?.joint_offsets ?? {}
  await expect.poll(async () => Object.keys(await offsets()), { timeout: 15_000 }).toEqual(['l_elbow'])
  expect(Math.hypot(...(await offsets()).l_elbow)).toBeGreaterThan(0.005)
  await expect(page.locator('[data-testid="placed-joints"]')).toContainText('1 placed by hand')
  await page.locator('[data-testid="placed-joints"] button', { hasText: 'Reset' }).click()
  await expect.poll(async () => Object.keys(await offsets()), { timeout: 15_000 }).toEqual([])
  await page.screenshot({ path: 'node_modules/.e2e/c2c-shells.png' })
  // FD3 (D228): the shell tried in place — while a try is shown no joint is placed
  const tryBtn = (k: string) => bench.locator(`[data-testid="skel-try"] button[data-try="${k}"]`)
  await tryBtn('fist').click()
  await expect(tryBtn('fist')).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(800)
  await page.mouse.move(at[0], at[1]); await page.mouse.down(); await page.mouse.move(at[0] + 24, at[1] + 6, { steps: 8 }); await page.mouse.up()
  await page.waitForTimeout(800)
  expect(Object.keys(await offsets())).toEqual([])
  await tryBtn('stance').click()
  // FD3: the Hands view's clay hand on the shell's arm — its wrist dragged is placed by hand; right-click resets it
  await page.locator('[data-testid="rig-panel"] [data-testid="rig-parts"] button', { hasText: 'Shell' }).click()
  await page.locator('[data-testid="shell-view"] button[data-view="hand"]').click()   // D230 (SB5): the hand on the Shell bench
  type HandHook = { __loom2RigHand?: { screen: () => [number, number] | null } }
  const wrist = () => page.evaluate(() => (window as unknown as HandHook).__loom2RigHand?.screen() ?? null)
  let wwas = ''
  await expect.poll(async () => { const p = JSON.stringify(await wrist()); const same = p !== 'null' && p === wwas; wwas = p; return same }, { timeout: 15_000, intervals: [400] }).toBe(true)
  const w0 = (await wrist())!
  await page.mouse.move(w0[0], w0[1]); await page.mouse.down(); await page.mouse.move(w0[0] + 20, w0[1] + 8, { steps: 8 }); await page.mouse.up()
  await expect.poll(async () => Object.keys(await offsets()), { timeout: 15_000 }).toEqual(['r_wrist'])
  let w1 = ''
  await expect.poll(async () => { const p = JSON.stringify(await wrist()); const same = p !== 'null' && p === w1; w1 = p; return same }, { timeout: 15_000, intervals: [400] }).toBe(true)   // rebuilt on the new body
  const w2 = (await wrist())!
  await page.mouse.click(w2[0], w2[1], { button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Reset the right wrist/ }).click()
  await expect.poll(async () => Object.keys(await offsets()), { timeout: 15_000 }).toEqual([])
  // D231: the Shell bench — the shell bound by its version's rig (the hybrid by default), a joint's weight shown; a Subtract stroke over the
  // chest is kept as it is let go (the rig's painted weights), a Remove faces stroke takes faces away; the way switched to heat and kept
  await page.locator('[data-testid="shell-view"] button[data-view="shell"]').click()
  const shellState = page.locator('[data-testid="shell-state"]')
  await expect(page.locator('[data-testid="shell-bench"]')).toHaveAttribute('data-bound', '1', { timeout: 30_000 })
  type Rig = { method: string; revision: number; weights: Record<string, Record<string, number[]>>; removed: Record<string, number[]> }
  const rigOf = async () => api<Rig>('GET', `/story/profiles/${who.id}/versions/v1/shell-rig`)
  expect((await rigOf()).method).toBe('sleeves')
  // the strokes at the shell's own first vertex through the bench's hook (the fake engine's shell is one large triangle: a press on the page
  // reaches no vertex within a brush's radius)
  type ShellHook = { __loom2ShellBench?: { vertex: (i: number) => [number, number, number] | null; strokeAt: (x: number, y: number, z: number) => void } }
  const strokeAtCorner = () => page.evaluate(() => { const h = (window as unknown as ShellHook).__loom2ShellBench!; const v = h.vertex(0)!; h.strokeAt(v[0], v[1], v[2]) })
  await page.locator('[data-testid="shell-tool"] button[data-tool="subtract"]').click()
  await strokeAtCorner()
  await expect.poll(async () => Object.values((await rigOf()).weights).reduce((n, m) => n + Object.keys(m).length, 0), { timeout: 15_000 }).toBeGreaterThan(0)
  await expect(shellState).toContainText('painted')
  await page.locator('[data-testid="shell-tool"] button[data-tool="remove"]').click()
  await strokeAtCorner()
  await expect.poll(async () => Object.values((await rigOf()).removed).reduce((n, l) => n + l.length, 0), { timeout: 15_000 }).toBeGreaterThan(0)
  await page.locator('[data-testid="shell-method"] button[data-method="heat"]').click()
  await expect.poll(async () => (await rigOf()).method, { timeout: 10_000 }).toBe('heat')
  // SB4: Smooth all kept on the rig (and the shell bound again with it)
  await page.locator('[data-testid="shell-smooth-all"]').fill('5')
  await expect.poll(async () => (await api<{ smooth: number }>('GET', `/story/profiles/${who.id}/versions/v1/shell-rig`)).smooth, { timeout: 10_000 }).toBe(5)
  await page.screenshot({ path: 'node_modules/.e2e/d231-shell.png' })
  // D232: Pose — a joint's dot clicked on the page takes the handle (and becomes the picked joint); turned, the bench is posed; Rest puts it
  // back. Draw paints the picked joint toward the weight set (1); Regions shows every joint's; Grow moves the picked region's edge
  await expect(page.locator('[data-testid="shell-bench"]')).toHaveAttribute('data-bound', '1', { timeout: 30_000 })
  type PoseHook = { __loom2ShellBench?: { joint: (j: string) => [number, number, number] | null; screen: (x: number, y: number, z: number) => [number, number]
    grabbed: () => string | null; turn: (j: string, d: [number, number, number]) => void; vertex: (i: number) => [number, number, number] | null
    strokeAt: (x: number, y: number, z: number) => void; weightAt: (i: number, j: string) => number } }
  await page.locator('[data-testid="shell-tool"] button[data-tool="pose"]').click()
  const elbowAt = await page.evaluate(() => { const h = (window as unknown as PoseHook).__loom2ShellBench!; const j = h.joint('r_elbow')!; return h.screen(j[0], j[1], j[2]) })
  await page.mouse.click(elbowAt[0], elbowAt[1])
  await expect.poll(() => page.evaluate(() => (window as unknown as PoseHook).__loom2ShellBench!.grabbed()), { timeout: 10_000 }).toBe('r_elbow')
  await expect(page.locator('[data-testid="shell-joint"]')).toHaveValue('r_elbow')
  await page.evaluate(() => (window as unknown as PoseHook).__loom2ShellBench!.turn('r_elbow', [-70, 0, 0]))
  await expect(page.locator('[data-testid="shell-bench"]')).toHaveAttribute('data-posed', '1')
  await page.locator('[data-testid="shell-rest"]').click()
  await expect(page.locator('[data-testid="shell-bench"]')).toHaveAttribute('data-posed', '0')
  await page.locator('[data-testid="shell-undo"]').click()                // the fake shell's one triangle back (Remove faces took it)
  await expect.poll(() => page.evaluate(() => (window as unknown as PoseHook).__loom2ShellBench!.vertex(0) !== null), { timeout: 15_000 }).toBe(true)
  await page.locator('[data-testid="shell-tool"] button[data-tool="draw"]').click()
  await expect(page.locator('[data-testid="shell-weight"]')).toHaveValue('1')
  await page.evaluate(() => { const h = (window as unknown as PoseHook).__loom2ShellBench!; const v = h.vertex(0)!; h.strokeAt(v[0], v[1], v[2]) })
  await expect.poll(() => page.evaluate(() => (window as unknown as PoseHook).__loom2ShellBench!.weightAt(0, 'r_elbow')), { timeout: 10_000 }).toBeGreaterThan(0.35)
  await page.locator('[data-testid="shell-show"] button[data-show="regions"]').click()
  await expect(page.locator('[data-testid="shell-bench"] .lab')).toContainText("every joint's region")
  await page.locator('[data-testid="shell-grow"]').click()
  await expect(shellState).toContainText('painted')
  await page.screenshot({ path: 'node_modules/.e2e/d232-shell.png' })
})

test('the hybrid final (D184, C5): a figure unticked as exact rides on the plate — the dialog says so, the final has no layer for it; the plate generated along the path makes its anchor stills (every five seconds and the last frame) before its clip, the clip queued with them as beats; the Stage clip card counts the range\'s other stills as anchors (Shots)', async ({ page }) => {
  test.setTimeout(420_000)                                                                   // the plate's chain on the fake engine and the layer's passes: long under the whole suite's load
  const made = await clayShot(page, `Hybrid ${Date.now().toString(36)}`)
  const nora = await addCharacter(page)
  const extra = await addCharacter(page)
  // the extra: not exact — on the plate
  const row = page.locator(`.outl-row[data-id="${extra.id}"], .outl-row`, { hasText: extra.name }).first()
  if (!(await row.evaluate((r) => r.classList.contains('active')))) await row.click()
  const exact = page.locator('[data-testid="figure-exact"] input[aria-label="exact — its own layer"]')
  await expect(exact).toBeChecked()
  await exact.click()
  await expect(page.locator('[data-testid="figure-exact"]')).toContainText('on the plate')
  type Doc = { id: string; objects: { id: string; name: string; exact?: boolean }[] }
  const doc = async () => api<Doc>('GET', `/stages/${made.stage}`)
  await expect.poll(async () => (await doc()).objects.find((o) => o.name === extra.name)?.exact, { timeout: 10_000 }).toBe(false)
  expect((await doc()).objects.find((o) => o.name === nora.name)?.exact).toBe(true)
  // six seconds at F16: 97 frames — anchors at 5 s and the last frame
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setLength: (n: number) => void } }).__loom2Stage.setLength(192))   // C3 (Q4, F37): the scene lengthened first (8 s), then the range
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 144))
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  const dialog = page.locator('.modal.ask')
  await expect(dialog).toContainText(/3 layers — the plate with 1 figure on it, 1 exact figure/)
  await dialog.locator('button.primary').click()
  await finalRows(page)
  await expect(page.locator('.final-section .final-row')).toBeVisible({ timeout: 120_000 })
  type Lay = { id: string; kind: string; method: string; status: string; still_asset_id: string | null; clip_id: string | null; extras: { object_id: string; profile_id: string | null }[]; beats: { frame: number; asset_id: string | null; job_id: string | null }[] }
  type Fin = { id: string; frames: number; stage_id: string; layers: Lay[] }
  const stage = (await doc()).id
  const fin = (await api<{ items: Fin[] }>('GET', `/finals?stage_id=${stage}`)).items[0]
  expect(fin.frames).toBe(97)
  expect(fin.layers.map((l) => `${l.kind}:${l.id}`)).toEqual(['plate:plate', `figure:${fin.layers[1].id}`, 'shadows:shadows'])
  expect(fin.layers[0].extras.map((x) => x.profile_id)).toEqual([extra.id])
  // the plate generated along the path — the final's own choice with a figure on it (finalShot's rule); the chip's menu says so: the first
  // still, then the anchors at frames 80 and 96, then the clip with them as beats
  const plateOf = async () => (await api<Fin>('GET', `/finals/${fin.id}`)).layers.find((l) => l.id === 'plate')!
  expect((await plateOf()).method).toBe('generated')
  await page.locator('.final-section li[data-kind="plate"] button.plate-method').click()
  await expect(page.locator('.ctx-menu button.item', { hasText: 'Generate it along the path again' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.locator('.final-section li[data-kind="plate"] button', { hasText: 'Make the plate' }).click()
  await expect.poll(async () => (await plateOf()).beats.map((b) => b.frame).join(','), { timeout: 20_000 }).toBe('80,96')
  await expect.poll(async () => (await plateOf()).still_asset_id, { timeout: 60_000 }).toBeTruthy()
  await expect.poll(async () => (await plateOf()).beats.every((b) => b.asset_id), { timeout: 120_000 }).toBe(true)
  await expect.poll(async () => (await plateOf()).status, { timeout: 120_000 }).toBe('done')
  const plate = await plateOf()
  type JobLite = { id: string; recipe: { kind: string; beats?: { frame: number; asset_id: string }[]; prompt_text: string } }
  const clip = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.recipe.kind === 'i2v' && j.recipe.beats?.length === 2)!
  expect(clip.recipe.beats!.map((b) => `${b.frame}:${b.asset_id}`)).toEqual(plate.beats.map((b) => `${b.frame}:${b.asset_id}`))
  expect(clip.recipe.prompt_text).toContain('only the people the clay shows')                                    // the extra rides the plate
  await page.screenshot({ path: 'node_modules/.e2e/c5-hybrid.png' })                                      // D263: the Stage clip card's anchors went with Process (Draft's keys hold pictures at frames)
})

test('Record (D181, C3): a scene has a length and the shot\'s range lies inside it — a range past it is refused until the scene is lengthened in Clay\'s Inspector; Record ▶ in Record mode writes the animatic as a clip under the shot, the header\'s row plays it and says current, then stale once the scene changed; Record again ▸ opens Clay in Record mode (Clay · Shots)', async ({ page }) => {
  const { shot, stage } = await clayShot(page, 'Record')
  type Doc = { length: number; range: { start: number; end: number }; size: { fps: number }; revision: number; objects: unknown[]; ambient: number | null }
  const doc = await api<Doc>('GET', `/stages/${stage}`)
  expect(doc.length).toBe(5 * doc.size.fps)                                                                       // Q4: the project's default
  expect(doc.range).toEqual({ start: 0, end: 5 * doc.size.fps - 1 })
  // RS3 (D197 Q2b): a shot is its scene — the header says the scene's frames (set on Clay's timeline; here through the record)
  await openShell(page, `shots/${shot}/flow`)                                                                    // RS4: the shot open in Shots (its levels are Clay's bench)
  await expect(page.locator('[data-testid="shots-animatic"]')).toHaveAttribute('data-state', 'none')
  await expect(page.locator('[data-testid="shots-range"] input')).toHaveCount(0)
  const d0 = await api<Doc>('GET', `/stages/${stage}`)
  await api('PUT', `/stages/${stage}`, { ...d0, range: { start: 0, end: 11 } })
  await page.reload(); await expect(page.locator('[data-testid="shots-range"]')).toContainText('frames 0–11')
  // Record ▸ → Clay in Record mode; the scene lengthened in the Inspector (nothing selected: the scene's own facts)
  await page.locator('[data-testid="shots-animatic"] button', { hasText: 'Record ▸' }).click()
  await expect(page.locator('[data-testid="clay-layer"]')).toBeVisible()
  await expect(page.locator('[data-testid="record-bar"]')).toBeVisible()
  await propsTab(page, 'shot')                                                                                   // K9b (D217): the shot's length is Properties' Shot tab
  await expect(page.locator('[data-testid="clay-shot-length"] input')).toHaveValue('5.0')
  await page.locator('.mode-pill button', { hasText: 'Build' }).click()
  const box = (await page.locator('canvas.stage-canvas').boundingBox())!
  await page.mouse.click(box.x + 60, box.y + box.height - 40)                                                     // empty floor, bottom-left: nothing selected (the tab stays)
  const len = page.locator('[data-testid="clay-shot-length"] input')
  await len.fill('8'); await len.press('Enter')
  await expect.poll(async () => (await api<Doc>('GET', `/stages/${stage}`)).length, { timeout: 15_000 }).toBe(8 * doc.size.fps)
  await expect(page.locator('[data-testid="clay-shot-length"] input')).toHaveValue('8.0')
  // Record ▶: the shot's twelve frames as the animatic — a clip of the project, its proxy under the shot, the version stamped
  await page.locator('.mode-pill button', { hasText: 'Record' }).click()
  await expect(page.locator('[data-testid="record-bar"] button', { hasText: 'Record ▶ · ≈ 0.5 s' })).toBeVisible()
  await page.locator('[data-testid="record-bar"] button', { hasText: /^Record ▶/ }).click()
  type An = { clip_id: string; asset_id: string | null; frames: number; fps: number; stage_id: string; stage_revision: number }
  const animatic = async () => (await api<{ versions: { animatic: An | null }[] }>('GET', `/story/shots/${shot}`)).versions[0].animatic
  await expect.poll(async () => (await animatic())?.frames ?? 0, { timeout: 120_000 }).toBe(12)
  const an = (await animatic())!
  const rev = (await api<Doc>('GET', `/stages/${stage}`)).revision
  expect(an.stage_id).toBe(stage); expect(an.stage_revision).toBe(rev); expect(an.fps).toBe(doc.size.fps)
  const asset = await api<{ kind: string; lineage_kind: string | null; origin: { payload: { shot_id: string } } | null }>('GET', `/assets/${an.asset_id}`)
  expect(asset.kind).toBe('video'); expect(asset.lineage_kind).toBe('animatic'); expect(asset.origin?.payload.shot_id).toBe(shot)
  const cards = await api<{ items: { shot_id: string; length_from: string | null; take_asset_id: string | null }[] }>('GET', '/story/shots/cards')
  const card = cards.items.find((x) => x.shot_id === shot)!
  expect(card.length_from).toBe('animatic'); expect(card.take_asset_id).toBe(an.asset_id)
  // the header's row: current, played here; stale once the scene changed; Record again ▸
  await openShell(page, `shots/${shot}/flow`)
  const row = page.locator('[data-testid="shots-animatic"]')
  await expect(row).toHaveAttribute('data-state', 'current')
  await expect(row).toContainText('12 frames')
  await row.locator('button', { hasText: '12 frames' }).click()
  await expect(row.locator('video')).toBeVisible()
  const now = await api<Doc>('GET', `/stages/${stage}`)
  await api('PUT', `/stages/${stage}`, { ...now, ambient: 1.3 })                                                 // the scene moved on
  await page.reload(); await expect(row).toBeVisible()                                                           // (a hash-only goto keeps the page and its cached scene)
  await expect(row).toHaveAttribute('data-state', 'stale')
  await expect(row).toContainText('stale since the scene changed')
  await row.locator('button', { hasText: 'Record again ▸' }).click()
  await expect(page.locator('[data-testid="record-bar"]')).toBeVisible()
})

test('the shot page\'s ledger and the storyboard\'s play (D181, C4): a shot is named at New shot and the storyboard\'s Flow begins at a Start the server wires (P12, P25); the header\'s performance row sets the method and its final row says what there is; Play walks the cards\' current pictures over the centre and stops; Final shows nothing of another shot (P23) (Shots)', async ({ page }) => {
  await openShell(page, 'shots')
  type Graph = { graph: { start: string | null; edges: { from: string; to: string }[]; nodes: { id: string }[] } }
  const first = (await api<Graph>('GET', '/story/flow')).graph
  // ＋ New shot asks the name; the first card's Flow gets a Start wired to it
  await page.locator('.s-new button', { hasText: 'New shot' }).click()
  await page.locator('.ctx-menu button', { hasText: /^New shot$/ }).click()                                 // RS3: New shot (its scene with it)
  const ask = page.locator('.modal.ask')
  await expect(ask).toContainText('New shot')
  await ask.locator('input').fill('The quay'); await ask.locator('button.primary').click()
  await expect(page.locator('[data-testid="clay-layer"]')).toBeVisible()                                     // a new shot opens its scene in Clay
  const g = (await api<Graph>('GET', '/story/flow')).graph
  expect(g.start).toBeTruthy()
  const shots = (await api<{ items: { id: string; name: string; owner_node: string | null; current: string; versions: { id: string; method: string | null; stage_id: string | null }[] }[] }>('GET', '/story/shots')).items
  const mine = shots.find((x) => x.name === 'The quay' || (x.owner_node && g.nodes.some((n) => n.id === x.owner_node)))!
  expect(g.edges.some((e) => e.from === g.start && e.to === mine.owner_node) || first.start !== null).toBe(true)   // Start → the first shot (a Flow with a Start already keeps it)
  // the ledger (RS5: read-only): the performance row's method — set in Clay's Process — and the final row
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
  await expect(page.locator('[data-testid="shots-header"]')).toContainText('The quay')
  const perf = page.locator('[data-testid="shots-row-performance"]')
  await expect(perf).toHaveAttribute('data-method', 'layered')
  await expect(perf).toContainText('no take yet')
  await expect(perf.locator('button', { hasText: 'Layered' })).toHaveCount(0)
  await perf.locator('button', { hasText: 'open in Draft ▸' }).click()                                     // proto04_UI WF2: the row opens Clay › Draft
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')
  await page.locator('[data-testid="draft-none"] [data-starter="one_pass"] .d-starter-go').click()         // D263: the starter picked is the method (was Process's card)
  await expect.poll(async () => (await api<{ versions: { method: string | null }[] }>('GET', `/story/shots/${mine.id}`)).versions[0].method, { timeout: 90_000 }).toBe('one_pass')
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
  await expect(perf).toHaveAttribute('data-method', 'one_pass')
  const fin = page.locator('[data-testid="shots-row-final"]')
  await expect(fin).toHaveAttribute('data-state', 'none')
  await expect(fin).toContainText('no final yet')
  await fin.locator('button', { hasText: 'Post ▸' }).click()
  await expect(page.locator('[data-testid="post-layer"]')).toBeVisible()                                     // PO0 (D204): the shot's Post
  await expect(page.locator('[data-testid="post-strip"]')).toBeVisible()
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
  // Play: the cards' current pictures in order over the centre — this shot has nothing yet, the player says so; Stop
  await page.locator('.s-new button', { hasText: 'Play' }).click()
  const player = page.locator('[data-testid="shots-player"]')
  await expect(player).toBeVisible()
  await expect(page.locator('.s-card.playing')).toHaveCount(1)
  await player.locator('button', { hasText: 'Stop' }).click()
  await expect(player).toHaveCount(0)
})

test("the Bin's kinds (D181, C6 · propo02 04 §4.7): a shot's home lists its kinds with counts as the tree's third level and as chips — a take and a still; a kind clicked shows that shelf alone, again the whole home; the Inspector names the kind; the search's tiles carry it; a take's right-click offers Re-take ▸ where it belongs; the drawer's tree has the kinds too (Bin)", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  type JobLite = { id: string; status: string; result: { asset_ids?: string[] } }
  const a = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: `Kinds ${tag}`, scene: 'new' })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const img = await freePicture()
  const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `kinds ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1' } } })).jobs[0]
  await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
  const take = (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.asset_ids![0]
  const still = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [img] })).ids[0]                          // a picture put in the shot's home: a still there
  type Node = { id: string; path: string; kinds: { id: string; count: number }[]; children: Node[] }
  const flat = (ns: Node[]): Node[] => ns.flatMap((n) => [n, ...flat(n.children)])
  const homeV1 = () => flat((await0 as unknown as { homes: Node[] }).homes).find((n) => n.path === `shots/${a.shot_id}`)!   // D205: no version folder
  let await0 = await api<{ homes: Node[] }>('GET', '/bin/tree')
  await api('POST', '/bin/move', { ids: [still], to: homeV1().id, confirm: true })
  await0 = await api<{ homes: Node[] }>('GET', '/bin/tree')
  expect(homeV1().kinds.map((k) => [k.id, k.count])).toEqual([['stills', 1], ['passes', 1], ['takes', 1]])   // D205: the clay start's pass in the same home                              // the third level, from the index
  // the tree: the shot's home unfolded shows its kinds with counts; one clicked shows that shelf alone
  await page.goto(`${appUrl()}#bin`)
  const tree = page.locator('[data-testid="bin-tree"]')
  const shot = tree.locator(`.b-node[data-path="shots/${a.shot_id}"]`)
  await expect(shot).toContainText(`Kinds ${tag}`)
  const chev = shot.locator('.b-chev[aria-label="Unfold"]')
  if (await chev.count()) await chev.click()
  await shot.locator('.b-open').first().click()
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('3')
  const takes = tree.locator(`.b-kind[data-path="shots/${a.shot_id}"][data-kind="takes"]`)
  await expect(takes).toContainText('takes'); await expect(takes).toContainText('1')
  await expect(tree.locator(`.b-kind[data-path="shots/${a.shot_id}"][data-kind="stills"]`)).toContainText('1')
  await takes.click()
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('1')
  await expect(page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${take}"]`)).toHaveCount(1)
  await expect(page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${still}"]`)).toHaveCount(0)
  await expect(page.locator('[data-testid="bin-shelves"] button.active')).toHaveText(/takes/)
  // the chips: the still's shelf, then the whole home again
  await page.locator('[data-testid="bin-shelves"] button[data-kind="stills"]').click()
  await expect(page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${still}"]`)).toHaveCount(1)
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('1')
  await page.locator('[data-testid="bin-shelves"] button[data-kind="stills"]').click()
  await expect(page.locator('[data-testid="bin-count"]')).toHaveText('3')
  await expect(page.locator('[data-testid="bin-shelves"] button.active')).toHaveCount(0)
  // the Inspector names the kind; the take's right-click offers its verb
  const tile = page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${take}"]`)
  await tile.click()
  await expect(page.locator('[data-testid="bin-kind"]')).toHaveText('takes')
  await tile.click({ button: 'right' })
  await expect(page.locator('.ctx-menu button.item', { hasText: 'Re-take ▸' })).toBeVisible()
  await page.keyboard.press('Escape')
  // the search's tiles carry the kind
  await page.locator('.w-left .b-search').fill(`kinds ${tag}`)
  await page.locator('.w-left .b-search').press('Enter')
  await expect(page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${take}"] .w-badge`)).toHaveText(/clip|takes/)
  // the drawer's tree has the kinds too
  await page.goto(`${appUrl()}#world`)
  await page.locator('.dock .dock-tabs button', { hasText: 'Bin' }).click()
  const homes = page.locator('[data-testid="bin-drawer-homes"]')
  const dchev = homes.locator(`.b-node[data-path="shots/${a.shot_id}"] .b-chev[aria-label="Unfold"]`)
  if (await dchev.count()) await dchev.click()
  await homes.locator(`.b-node[data-path="shots/${a.shot_id}"] .b-open`).first().click()
  await expect(homes.locator(`.b-kind[data-path="shots/${a.shot_id}"][data-kind="takes"]`)).toBeVisible()
})

test("the model card everywhere (D186): Clay's Still lists the clay method's models with Klein 9B first, FLUX.2 dev picked runs the still at its Turbo settings and the job says so; the Final shot's plate shares the pick; Edit's Inpaint has the cards and the hero model halves the candidates", async ({ page }) => {
  test.setTimeout(150_000)
  await clayShot(page, 'Cards')
  await libAdd(page, 'blocks', 'block')                                                   // RS8: the preset room retired
  await addCharacter(page)
  await fromStageIn(page)
  const caps = await api<{ models: Record<string, { label: string; recipes: { inpaint_hero?: boolean }; te_options?: { id: string; default?: boolean }[] }>; stage: { methods: Record<string, { model_id: string; models: { id: string; label: string; measured: boolean }[] }> }; defaults: { inpaint: string } }>('GET', '/capabilities')
  const clay = caps.stage.methods.clay
  const dev = Object.entries(caps.models).find(([, m]) => m.recipes.inpaint_hero)![0]                     // the hero model (dev), by its recipes — no model id in the test (D65)
  expect(clay.models[0].id).toBe(clay.model_id); expect(clay.models[0].measured).toBe(true)                 // the measured default first
  const cards = page.locator('[data-testid="still-models"] .model-card')
  await expect(cards).toHaveCount(clay.models.length)
  await expect(cards.first()).toHaveClass(/active/)
  // RS6j (D31): the Still's encoder — Klein's alternate rides the still's recipe; another model clears it
  const enc = page.locator('[data-testid="still-encoder"]')
  const kleinTe = caps.models[clay.model_id].te_options ?? []
  expect(kleinTe.length).toBeGreaterThan(1)
  const alt = kleinTe.find((o) => !o.default)!.id
  const sent = page.waitForRequest((r) => r.url().includes('/recipes/preview') && (r.postData() ?? '').includes(`"te_id":"${alt}"`))
  await enc.selectOption(alt)
  await sent
  await page.locator(`[data-testid="still-models"] .model-card[data-model="${dev}"]`).click()
  if ((caps.models[dev].te_options ?? []).length > 1) await expect(enc).toHaveValue('')
  else await expect(enc).toHaveCount(0)
  await expect(page.locator(`[data-testid="still-models"] .model-card[data-model="${dev}"]`)).toHaveClass(/active/)
  await expect(page.locator('[data-testid="still-foot"] .estimate')).toContainText(new RegExp(caps.models[dev].label.split(' · ')[0]), { timeout: 15_000 })   // the preview names the pick (T8)
  await page.locator('.shot-tab button', { hasText: /^Render passes$/ }).click()
  await page.locator('.shot-tab .shot-prompt').fill('a sunlit courtyard')
  const go = page.locator('[data-testid="still-foot"] button.primary', { hasText: /^Render frame/ })
  await expect(go).toBeEnabled({ timeout: 30_000 })
  const before = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  await go.click()
  type JobLite = { id: string; status: string; recipe: { kind: string; model_id?: string | null }; result: { compiled?: { model_id?: string; turbo?: boolean; guidance?: number | null; steps?: number } } | null }
  const mine = async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => !before.has(j.id) && j.recipe.kind === 'stage_shot')
  await expect.poll(async () => (await mine())?.status, { timeout: 60_000 }).toBe('done')
  const job = (await mine())!
  expect(job.recipe.model_id).toBe(dev)                                                                     // the recipe carries the pick
  expect(job.result?.compiled).toMatchObject({ model_id: dev, turbo: true, guidance: 4, steps: 8 })         // and the graph ran it at its edit settings
  // the Final shot's plate shares the Still's pick
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 8))
  await makeFinalShot(page)                                                                    // D267: the Layered tile's make them (was Process › Layered)
  await page.locator('.modal.ask button.primary').click()
  await finalRows(page)
  await expect(page.locator('.final-section .final-row')).toBeVisible({ timeout: 60_000 })
  await expect(page.locator('[data-testid="final-plate-model"] .model-card.active')).toHaveAttribute('data-model', dev)
  // Edit's AI tab: Inpaint's cards, the hero picked halves the candidates; Outpaint and Refine have theirs
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  await binTiles(page).nth(8).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Select subject…/ }).click()
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true, tool: 'ai' })
  await page.getByRole('button', { name: 'Inpaint', exact: true }).click()
  const inpaint = page.locator('[data-testid="ai-inpaint-models"] .model-card')
  await expect(inpaint.first()).toHaveAttribute('data-model', caps.defaults.inpaint)                       // the Fill default first
  await expect(inpaint.first()).toHaveClass(/active/)
  await page.locator(`[data-testid="ai-inpaint-models"] .model-card[data-model="${dev}"]`).click()
  await expect(page.locator('.tool-opts').getByText(/^count/)).toBeVisible()
  await expect(page.locator('button.primary', { hasText: /^AI ▶ Inpaint ×2$/ })).toHaveCount(1)              // the hero model: 2 candidates (Fill Hero, as a card)
  // D237: the paste-back's calculation in Inpaint's Advanced — the app's settings, kept at once
  const inAdv = page.locator('#edit-sec-ai .ai-advanced')
  if (await inAdv.locator('.props-head').getAttribute('aria-expanded') !== 'true') await inAdv.locator('.props-head').click()
  const pasteRack = page.locator('[data-testid="edit-rack-paste"]')
  await pasteRack.locator('[data-testid="edit-rack-paste-toggle"]').click()
  await expect(pasteRack.locator('[data-field="clone_smooth"] input')).toHaveValue('2')
  await pasteRack.locator('[data-field="clone_smooth"] input').fill('3'); await pasteRack.locator('[data-field="clone_smooth"] input').press('Enter')
  await expect.poll(async () => (await api<{ edit_calc: { clone_smooth: number } }>('GET', '/settings')).edit_calc.clone_smooth, { timeout: 10_000 }).toBe(3)
  await expect(pasteRack.locator('[data-testid="edit-rack-paste-toggle"]')).toContainText('1 changed')   // the page shows what is kept (T8)
  await page.screenshot({ path: 'node_modules/.e2e/d237-paste-rack.png' })
  await pasteRack.locator('[data-testid="edit-rack-paste-defaults"]').click()
  await expect.poll(async () => (await api<{ edit_calc: { clone_smooth: number } }>('GET', '/settings')).edit_calc.clone_smooth, { timeout: 10_000 }).toBe(2)
  await pasteRack.locator('[data-testid="edit-rack-paste-toggle"]').click()
  await page.getByRole('button', { name: 'Outpaint', exact: true }).click()
  await expect(page.locator('[data-testid="ai-outpaint-models"] .model-card').first()).toHaveClass(/active/)
  await page.getByRole('button', { name: 'Refine', exact: true }).click()
  await expect(page.locator('[data-testid="ai-refine-models"] .model-card.active')).toHaveCount(1)
  await page.screenshot({ path: 'node_modules/.e2e/d186-cards.png' })
  // K1e (D210, G2): Refine's Advanced shows the fields it owed, from their declarations; set, they reach the job
  const adv = page.locator('#edit-sec-ai .ai-advanced')
  if (await adv.locator('.props-head').getAttribute('aria-expanded') !== 'true') await adv.locator('.props-head').click()
  const steps = adv.locator('[data-decl="i2i.steps"]')
  await expect(steps).toHaveAttribute('placeholder', "the model's")
  const device = adv.locator('[data-decl="i2i.te_device"]')
  const gguf = (await device.getAttribute('data-fixed')) !== null                                           // T8: a GGUF encoder loads on the default device
  if (gguf) await expect(device).toContainText('GGUF'); else await expect(device.locator('button.active')).toHaveText('the GPU')
  await expect(adv.locator('.lora-slots h4')).toContainText('LORA SLOTS')
  await steps.fill('12')
  if (!gguf) await adv.locator('[data-decl="i2i.te_device"] button', { hasText: 'the CPU' }).click()
  await adv.screenshot({ path: 'node_modules/.e2e/k1e-refine-advanced.png' })
  const refineBefore = new Set((await api<{ items: { id: string }[] }>('GET', '/jobs')).items.map((j) => j.id))
  await page.locator('button.primary', { hasText: /^AI ▶ Refine/ }).click()
  await expect.poll(async () => (await api<{ items: { id: string; recipe: { kind: string; steps?: number; te_device?: string } }[] }>('GET', '/jobs')).items
    .filter((j) => !refineBefore.has(j.id) && j.recipe.kind === 'i2i').map((j) => [j.recipe.steps, j.recipe.te_device ?? null])[0], { timeout: 30_000 }).toEqual([12, gguf ? null : 'cpu'])
  // K1f: Inpaint's Advanced rows are its declarations (each with its ?)
  await page.getByRole('button', { name: 'Inpaint', exact: true }).click()
  const iadv = page.locator('#edit-sec-ai .ai-advanced')
  if (await iadv.locator('.props-head').getAttribute('aria-expanded') !== 'true') await iadv.locator('.props-head').click()
  await expect(iadv.locator('[data-decl="inpaint.blend"] button.active')).toHaveText('feather')
  await expect(iadv.locator('[data-decl="inpaint.margin_pct"]')).toBeVisible()
  await iadv.screenshot({ path: 'node_modules/.e2e/k1f-inpaint-advanced.png' })
})

test('the licence question at startup (D199): a confirmation not yet answered is asked when the app starts; Later asks again at the next start; ticked and saved it is kept and not asked again', async ({ page }) => {
  type S = { licences_answered: string[]; h3_licence_confirmed: boolean }
  const s0 = await api<S>('GET', '/settings')
  try {
    await api('PUT', '/settings', { licences_answered: [], h3_licence_confirmed: false })
    const dlg = page.locator('[data-testid="licence-prompt"]')
    await openShell(page, 'world/sketches')
    await expect(dlg).toBeVisible()
    await expect(dlg).toContainText('MiniMax H3')
    await dlg.getByRole('button', { name: 'Later' }).click()
    await expect(dlg).toHaveCount(0)
    await page.reload()                                                                                        // the next start: asked again
    await expect(page.locator('.frame.ui2')).toBeVisible()
    await expect(dlg).toBeVisible()
    await dlg.getByLabel('confirm MiniMax H3').check()
    await dlg.getByRole('button', { name: 'Save' }).click()
    await expect(dlg).toHaveCount(0)
    await expect.poll(async () => await api<S>('GET', '/settings')).toMatchObject({ h3_licence_confirmed: true, licences_answered: ['h3_licence_confirmed'] })
    await page.reload()
    await expect(page.locator('[data-testid="world-sketches"]')).toBeVisible()
    await page.waitForFunction(() => { const st = (window as unknown as { __loom2Session?: { getState: () => { settings: unknown; capabilities: unknown } } }).__loom2Session?.getState(); return !!(st?.settings && st?.capabilities) })
    await page.waitForTimeout(300)                                                                             // a render after both arrived
    await expect(dlg).toHaveCount(0)                                                                           // answered: not asked again
  } finally {
    await api('PUT', '/settings', { licences_answered: s0.licences_answered, h3_licence_confirmed: s0.h3_licence_confirmed })
  }
})

test("keys on a node's settings (K7d, proto03 17 §2.3): Mask from depth's growth keyed at frames 0 and 30 in Draft's Inspector, the frames between eased; a setting not keyable greys Key it here and says why; a GPU node's settings have no key", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Keys ${tag}`, scene: 'new' })
  const made = await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, {})
  const gid = made.versions[0].draft_graph_id
  const g0 = await api<{ revision: number }>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { base: g0.revision, graph: { ...g0, nodes: [
    { id: 'still', kind: 'picture_asset', props: { asset_id: pic }, at: [0, 0] },
    { id: 'clip', kind: 'picture_to_clip', props: {}, inputs: { start: { node: 'still' } }, at: [280, 0] },
    { id: 'mask', kind: 'mask_from_depth', props: {}, inputs: { depth: { node: 'clip' } }, at: [560, 0] }] } })
  const mask = async () => (await api<{ nodes: { id: string; props: Record<string, unknown>; keys: Record<string, { frame: number; value: number }[]> }[] }>('GET', `/graphs/${gid}`)).nodes.find((n) => n.id === 'mask')!
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
  const editor = page.locator('[data-testid="draft-editor"]'), insp = page.locator('[data-testid="draft-inspector"]')
  await editor.locator('.react-flow__node[data-id="mask"]').click()
  await expect(insp).toHaveAttribute('data-node', 'mask')
  const frame = insp.locator('[data-testid="draft-key-frame"]'), grow = insp.locator('[data-prop="grow"]'), key = insp.locator('[data-key-prop="grow"]')
  await expect(frame).toBeVisible()
  await expect(key).toHaveAttribute('data-state', 'none')
  await expect(insp.locator('[data-key-prop="eps"]')).toHaveCount(0)                                       // declared not keyable: no key button
  await grow.fill('2'); await grow.blur()                                                                   // not keyed: the setting itself
  await expect.poll(async () => (await mask()).props, { timeout: 10_000 }).toEqual({ grow: 2 })
  await key.click()                                                                                          // ◇ at frame 0: the value shown, keyed
  await expect(key).toHaveAttribute('data-state', 'here')
  await frame.fill('30')
  await expect(key).toHaveAttribute('data-state', 'keyed')
  await grow.fill('8'); await grow.blur()                                                                   // keyed: the field writes its key at the frame
  await expect(key).toHaveAttribute('data-state', 'here')
  await expect.poll(async () => (await mask()).keys.grow?.map((k) => [k.frame, k.value]), { timeout: 10_000 }).toEqual([[0, 2], [30, 8]])
  await expect(insp.locator('.d-keymark')).toHaveCount(2)
  await frame.fill('15')
  await expect(grow).toHaveValue('5')                                                                       // eased: halfway between 2 and 8
  await insp.locator('[data-keymark="30"]').click()                                                         // a key's mark goes to its frame
  await expect(frame).toHaveValue('30')
  // a setting not keyable: its right-click greys Key it here and says why
  await insp.locator('[data-prop-label="eps"]').click({ button: 'right' })
  const item = page.locator('.ctx-menu button.item', { hasText: 'Key it here' })
  await expect(item).toBeDisabled()
  await expect(item).toHaveAttribute('title', /only grow vary over the frames/)
  await page.keyboard.press('Escape')
  await expect(page.locator('.ctx-menu')).toHaveCount(0)                                                   // Escape closes a menu of greyed items too
  await frame.fill('15')
  await expect(grow).toHaveValue('5')
  await page.screenshot({ path: 'node_modules/.e2e/k7d-node-keys.png' })
  // a GPU node makes its frames in one job: no key buttons
  await editor.locator('.react-flow__node[data-id="clip"]').click()
  await expect(insp).toHaveAttribute('data-node', 'clip')
  await expect(insp.locator('[data-key-prop]')).toHaveCount(0)
  await expect(insp.locator('[data-testid="draft-key-frame"]')).toHaveCount(0)
})

test("movie strips (K8a, D214 · proto03 18): a shot laid as a strip of its state; a newer output marks it and Assemble again keeps it as it is (Q13); its Update ▸ takes it; marked final, the strip reads final; the Shots bin lists the shot's output by its state", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  type NodeLite = { id: string; shot_id: string }
  type JobLite = { id: string; status: string; result: { clip_id?: string } }
  const a = await api<NodeLite>('POST', '/story/flow/nodes', { type: 'shot', title: `Strip ${tag}` })
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const take = async (use: boolean) => {
    const job = (await api<{ jobs: { id: string }[] }>('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(a.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: tag }, stage: false,
      origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: a.shot_id, version: 'v1', ...(use ? { use: true } : {}) } } })).jobs[0]
    await expect.poll(async () => (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)?.status, { timeout: 60_000 }).toBe('done')
    return (await api<{ items: JobLite[] }>('GET', '/jobs')).items.find((j) => j.id === job.id)!.result.clip_id!
  }
  const c1 = await take(false)                                                                              // the shot's first clip: its draft
  const name = `Strips ${tag}`
  const tl0 = await api<{ id: string; revision: number }>('POST', '/timelines', { name, fps: 24, w: 64, h: 36 })
  type TL = { id: string; revision: number; clips: { clip_id: string }[] }
  const tl = async () => (await api<{ items: TL[] }>('GET', '/timelines')).items.find((t) => t.id === tl0.id)!
  const assemble = async () => (await api<{ report: { placed: string[]; newer: string[]; kept: string[] } }>('POST', `/timelines/${tl0.id}/assemble`,
    { revision: (await tl()).revision, route: {}, shots: [{ shot_id: a.shot_id, node_id: a.id }] })).report
  expect((await assemble()).placed).toEqual([`Strip ${tag}`])
  await page.goto(`${appUrl()}#episode`)
  await page.locator('.seq-row', { hasText: name }).click()
  const strip = page.locator('.e-stage .cut-clip.k-take')
  await expect(strip).toHaveCount(1)
  await expect(strip.locator('.cut-state')).toHaveAttribute('data-state', 'draft')
  // a newer take used as the shot's clip: the strip says so — and Assemble again leaves it as it is
  const c2 = await take(true)
  const badge = strip.locator('.seq-changed')
  await expect(badge).toContainText('newer draft', { timeout: 15_000 })
  await expect(strip.locator('.cut-state')).toHaveAttribute('data-state', 'older')                          // its clip is an older take now
  const again = await assemble()
  expect([again.newer, again.placed]).toEqual([[`Strip ${tag}`], []])
  expect((await tl()).clips.map((x) => x.clip_id)).toEqual([c1])                                           // Q13: a fixed copy
  // Update ▸ is the author's
  await badge.click()
  await expect.poll(async () => (await tl()).clips.map((x) => x.clip_id), { timeout: 10_000 }).toEqual([c2])
  await expect(badge).toHaveCount(0)
  await expect(strip.locator('.cut-state')).toHaveAttribute('data-state', 'draft')
  // the version marked final: the same clip reads as the final strip, and the Shots bin offers the shot's final
  await api('POST', `/story/shots/${a.shot_id}/versions/v1/finalize`)
  await expect(strip.locator('.cut-state')).toHaveAttribute('data-state', 'final', { timeout: 10_000 })
  await expect(page.locator(`.shots-bin .seq-clip-card[data-shot="${a.shot_id}"]`)).toHaveAttribute('data-state', 'final')
  await page.screenshot({ path: 'node_modules/.e2e/k8a-strips.png' })
})

test("the Library's groups as copies (K8b, Q4 · proto03 18 §3): a group saved to the Library becomes a copy of it; Add ▾ › From the Library drops a copy into another shot's draft; saved again, the other copy shows the Library's is newer and Copy again takes it", async ({ page }) => {
  test.setTimeout(120_000)
  const tag = Date.now().toString(36)
  type G = { id: string; revision: number; nodes: { id: string; kind: string; props: Record<string, unknown>; source?: { library_id: string; revision: number } | null; graph?: { nodes: { id: string; props: Record<string, unknown> }[] } | null }[] }
  const draft = async (title: string) => {
    const s = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title, scene: 'new' })
    const made = await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${s.shot_id}/versions/v1/draft`, {})
    return { sid: s.shot_id, gid: made.versions[0].draft_graph_id }
  }
  const one = await draft(`Crowd A ${tag}`), two = await draft(`Crowd B ${tag}`)
  const group = (grow: number) => ({ id: 'crowd', kind: 'group', label: 'the crowd', props: {}, inputs: {}, at: [0, 0], graph: { id: 'grf_crowd', name: 'the crowd', nodes: [
    { id: 'gin', kind: 'group_input', props: { ports: { depth: 'frames' } } },
    { id: 'mask', kind: 'mask_from_depth', props: { grow }, inputs: { depth: { node: 'gin', out: 'depth' } } },
    { id: 'gout', kind: 'group_output', props: {}, inputs: { mask: { node: 'mask' } } }] } })
  const g1 = await api<G>('GET', `/graphs/${one.gid}`)
  await api('PUT', `/graphs/${one.gid}`, { base: g1.revision, graph: { ...g1, nodes: [group(10)] } })
  const name = `Crowd mask ${tag}`
  const editor = page.locator('[data-testid="draft-editor"]')
  const card = (id: string) => editor.locator(`.react-flow__node[data-id="${id}"]`)
  const save = async () => {
    await card('crowd').click({ button: 'right' })
    await page.locator('.ctx-menu button.item', { hasText: 'Save to the Library…' }).click()
    await page.locator('.modal.ask input').fill(name)
    await page.locator('.modal.ask button.primary').click()
  }
  type Item = { id: string; name: string; revision: number }
  const item = async () => (await api<Item[]>('GET', '/graphs/library')).find((x) => x.name === name)
  await page.goto(`${appUrl()}#clay/shot/${one.sid}/draft`)
  await expect(card('crowd')).toBeVisible()
  await save()
  await expect.poll(async () => (await item())?.revision ?? 0, { timeout: 10_000 }).toBe(1)
  await expect(card('crowd').locator('.d-lib')).toHaveText('lib')                                          // the group is a copy of it now
  // shot B: Add ▾ › From the Library
  await page.goto(`${appUrl()}#clay/shot/${two.sid}/draft`)
  await expect(editor).toBeVisible()
  await editor.locator('.d-editor-bar button', { hasText: 'Add ▾' }).click()
  await page.locator('.ctx-menu button.item', { hasText: name }).click()
  await expect(card('group')).toBeVisible()
  await expect(card('group').locator('.d-lib')).toHaveText('lib')
  const copyGrow = async () => (await api<G>('GET', `/graphs/${two.gid}`)).nodes.find((n) => n.id === 'group')?.graph?.nodes.find((n) => n.id === 'mask')?.props.grow
  expect(await copyGrow()).toBe(10)
  expect((await api<G>('GET', `/graphs/${two.gid}`)).nodes.find((n) => n.id === 'group')?.source).toEqual({ library_id: (await item())!.id, revision: 1 })
  // shot A's group made wider and saved again — over its own item
  const g1b = await api<G>('GET', `/graphs/${one.gid}`)
  await api('PUT', `/graphs/${one.gid}`, { base: g1b.revision, graph: { ...g1b, nodes: g1b.nodes.map((n) => (n.id === 'crowd' ? { ...group(24), source: n.source } : n)) } })
  await page.goto(`${appUrl()}#clay/shot/${one.sid}/draft`)
  await expect(card('crowd')).toBeVisible()
  await save()
  await expect.poll(async () => (await item())?.revision ?? 0, { timeout: 10_000 }).toBe(2)
  expect((await api<Item[]>('GET', '/graphs/library')).filter((x) => x.name === name)).toHaveLength(1)
  // shot B's copy: the Library's is newer; Copy again takes it
  await page.goto(`${appUrl()}#clay/shot/${two.sid}/draft`)
  await expect(card('group').locator('.d-lib')).toHaveText('lib ●', { timeout: 10_000 })
  await page.screenshot({ path: 'node_modules/.e2e/k8b-library.png' })
  await card('group').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Copy again from the Library' }).click()
  await expect.poll(copyGrow, { timeout: 10_000 }).toBe(24)
  await expect(card('group').locator('.d-lib')).toHaveText('lib')
})

test("a set's blocks (K8d, D215 · proto03 18 §4.2): Add a block › a wall makes the blocks the set's own and its inner side a face, baked; its fields size it; removed from its row's right-click, its face goes; Lay from the kind again drops them", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36)
  type Block = { id: string; pos: number[]; size: number[]; inner: string }
  type PS = { kind: string; blocks: Block[] | null; faces: { id: string; baked_asset_id: string | null }[]; baked_key: string | null }
  type ProfileLite = { id: string; revision: number; versions: { id: string; place_set: PS | null }[] }
  const img = await freePicture()
  const place = await api<ProfileLite>('POST', '/story/profiles', { name: `Blocks ${tag}`, cls: 'place', appearance: 'a plain room' })
  await api('PUT', `/story/profiles/${place.id}/versions/v1/anim-ref`, { side: 'front', asset_id: img })
  const prof = async () => api<ProfileLite>('GET', `/story/profiles/${place.id}`)
  const ps = async () => (await prof()).versions[0].place_set
  await api('PUT', `/story/profiles/${place.id}/versions/v1/set`, { revision: (await prof()).revision, place_set: { kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 }, parts: {}, faces: [], baked_key: null,
    sources: [{ asset_id: img, camera: { pos: [0.3, 1.6, 2], target: [0.1, 1.3, -3], roll: 0, focal_mm: 24, sensor_mm: 36 }, relief_asset_id: null, assumed: [], lens_deg: 73.7 }] } })
  await openLibrary(page, 'place', place.id)
  const sec = page.locator('section.place-set'), blocks = sec.locator('[data-testid="set-blocks"]')
  await expect.poll(async () => (await ps())?.faces.filter((f) => f.baked_asset_id).length ?? 0, { timeout: 30_000 }).toBe(5)   // baked as its kind laid it
  await expect(blocks).toHaveAttribute('data-own', 'no')
  await expect(blocks.locator('.set-block')).toHaveCount(5)
  const key0 = (await ps())!.baked_key
  // Add a block › a wall: the set's own blocks now, the new wall's inner side a face — Bake again ▶ bakes it as any face
  await blocks.locator('button[aria-label="Add a block"]').click()
  await page.locator('.ctx-menu button.item', { hasText: 'Add a wall' }).click()
  await expect.poll(async () => (await ps())?.blocks?.map((b) => b.id).includes('wall_2') ?? false, { timeout: 10_000 }).toBe(true)
  await expect(blocks).toHaveAttribute('data-own', 'yes')
  await expect(sec.locator('fieldset.set-layout .set-kind button').first()).toBeDisabled()                // the kind and sizes lay nothing now
  await sec.locator('button', { hasText: /^Bake again/ }).click()
  await expect.poll(async () => { const p = (await ps())!; return p.baked_key !== key0 && !!p.faces.find((f) => f.id === 'wall_2')?.baked_asset_id }, { timeout: 30_000 }).toBe(true)
  // its fields: 2 m wide
  await expect(blocks.locator('.set-block[data-block="wall_2"] .set-block-fields')).toBeVisible()          // the new block's row is open
  await expect(blocks.locator('.set-block[data-block="wall_2"] .set-block-name')).toHaveText('wall 2')
  const width = blocks.locator('input[aria-label="wall_2: width"]')
  await width.fill('2'); await width.press('Enter')
  await expect.poll(async () => (await ps())!.blocks!.find((b) => b.id === 'wall_2')!.size[0], { timeout: 10_000 }).toBe(2)
  await page.screenshot({ path: 'node_modules/.e2e/k8d-blocks.png' })
  // removed from its row's right-click: the block and its face go
  await blocks.locator('.set-block[data-block="wall_2"]').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Remove the block' }).click()
  await expect.poll(async () => { const p = (await ps())!; return [p.blocks!.some((b) => b.id === 'wall_2'), p.faces.some((f) => f.id === 'wall_2')] }, { timeout: 10_000 }).toEqual([false, false])
  // Lay from the kind again
  await blocks.locator('button', { hasText: /^Lay from the kind again/ }).click()
  await page.locator('.modal.ask button.primary').click()
  await expect.poll(async () => (await ps())!.blocks, { timeout: 10_000 }).toBeNull()
  await expect(blocks).toHaveAttribute('data-own', 'no')
  await expect(sec.locator('fieldset.set-layout .set-kind button').first()).toBeEnabled()
})

test("a starter street (K8d-2, D215 · Q9): a place with no picture lays a street of blocks from its starter button; its faces baked blank, every texel the Fill's; Fill ▶ paints each whole; the Set tab draws it in 3D (D270)", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  type Face = { id: string; baked_asset_id: string | null; texture_asset_id: string | null; seen: number | null; bad: number | null; filled: boolean }
  type PS = { kind: string; sources: unknown[]; blocks: unknown[] | null; faces: Face[] }
  type ProfileLite = { id: string; revision: number; versions: { id: string; place_set: PS | null }[] }
  const place = await api<ProfileLite>('POST', '/story/profiles', { name: `Starter street ${tag}`, cls: 'place', appearance: 'a quiet market street of old stone houses' })
  const ps = async () => (await api<ProfileLite>('GET', `/story/profiles/${place.id}`)).versions[0].place_set
  await openLibrary(page, 'place', place.id)
  const sec = page.locator('section.place-set')
  await sec.locator('.set-starter button', { hasText: /^A street/ }).click()                             // proto04_world WP17: a button in sight, not a menu
  await expect.poll(async () => (await ps())?.faces.filter((f) => f.baked_asset_id).length ?? 0, { timeout: 30_000 }).toBe(6)
  const laid = (await ps())!
  expect([laid.kind, laid.sources.length, laid.blocks]).toEqual(['street', 0, null])                       // blocks laid from its kind, no picture
  expect(laid.faces.every((f) => f.seen === 0 && f.bad === 1)).toBe(true)                                    // blank: every texel the Fill's
  await expect(sec.locator('[data-testid="set-blocks"] .set-block')).toHaveCount(6)
  await expect(sec.locator('.set-face')).toHaveCount(6)
  // Fill ▶: every face painted whole (the fake engine's)
  await sec.locator('button', { hasText: /^Fill what the picture never saw/ }).click()
  await expect.poll(async () => (await ps())?.faces.filter((f) => f.filled).length ?? 0, { timeout: 120_000 }).toBe(6)
  await page.screenshot({ path: 'node_modules/.e2e/k8d-starter.png' })
  // D270: the Set tab draws the street in its centre (its own camera: there is no picture's)
  await expect(page.locator('[data-testid="world-clay"] [data-testid="stage-look"] canvas').first()).toBeVisible({ timeout: 20_000 })
})

test("Properties (K9a–K9b, D217 · proto03 19 §2): Clay's right column is Properties — the Object tab shows the scene's facts, a picked camera shows its editor; the Bin tab lists the homes and their things (D268), Settings sets the length a new scene starts with; a new pick shows the Object tab again; the Shot tab holds the length and words, the Render tab the size, passes and still", async ({ page }) => {
  await clayShot(page, 'Properties')
  await section(page, 'scene')
  const props = page.locator('[data-testid="properties"][data-place="clay.scene"]')
  await expect(props).toHaveAttribute('data-tab', 'object')
  await expect(props.locator('.props-tabs button')).toHaveText(['Object', 'Shot', 'Render', 'Bin'])
  await expect(props.locator('[data-testid="clay-inspector"] [data-testid="clay-selection-none"]')).toBeVisible()          // nothing picked: the scene's facts
  await page.locator('.outl-row[data-row="camera"]').first().click()
  await expect(props.locator('.sel-editor h4')).toContainText('Camera 1')
  // D268: the Bin tab, picked by hand, stays while the pick does — its homes a tree, a count in brackets; a home unfolded lists its things
  await props.locator('.props-tabs button[data-tab="bin"]').click()
  await expect(props).toHaveAttribute('data-tab', 'bin')
  const tree = props.locator('[data-testid="bin-panel"] [role="tree"]')
  await expect(tree.locator('.bp-row').first()).toContainText(/\(\d+\)/)
  await tree.locator('.bp-home[data-path="world"] > .bp-row').click()
  await tree.locator('.bp-home[data-path="world/sketches"] > .bp-row').click()
  await expect(tree.locator('.bp-home[data-path="world/sketches"] .bp-thing').first()).toBeVisible({ timeout: 15_000 })
  await page.screenshot({ path: 'node_modules/.e2e/d268-bin-panel.png' })
  // the length a new scene starts with: Settings' Project section (D268: once Properties' Project tab)
  await page.locator('button[aria-label="app menu"]').click()
  await page.locator('.menu button', { hasText: /^Settings…/ }).click()
  const def = page.locator('.modal input[aria-label="new scenes (s)"]')
  await def.fill('7'); await def.press('Enter')
  await expect.poll(async () => (await api<{ scene_seconds: number }>('GET', '/project')).scene_seconds).toBe(7)
  await expect(page.locator('.modal [data-testid="project-props"]')).toContainText('fps')
  await page.locator('.modal-backdrop').click({ position: { x: 4, y: 4 } })
  // a new pick (the scene itself) shows the Object tab again
  await page.locator('.outl-row[data-row="stage"]').click()
  await expect(props).toHaveAttribute('data-tab', 'object')
  await expect(props.locator('.sel-editor')).toContainText('the project format')
  await api('PUT', '/project/defaults', { scene_seconds: 5 })
  // K9b (D217): the Shot tab holds the shot's description and length, the Render tab its size, passes and still; the header keeps the shot
  await expect(page.locator('[data-testid="clay-shot-header"] [data-testid="clay-shot-length"]')).toHaveCount(0)
  await propsTab(page, 'shot')
  await expect(props.locator('[data-testid="clay-shot-length"] input')).toHaveValue('5.0')
  await expect(props.locator('input[aria-label="description"]')).toBeVisible()
  await expect(props.locator('[data-testid="shots-words"]')).toBeVisible()
  await propsTab(page, 'render')
  await expect(props.locator('[data-testid="render-passes"] [data-passes-state]')).toContainText('No passes yet')
  await expect(props.locator('[data-testid="render-still"] .shot-tab')).toBeVisible()
  await expect(props.locator('[data-testid="render-props"] > .kv').first()).toContainText('1920×1080 · 24 fps')
  await page.screenshot({ path: 'node_modules/.e2e/k9b-render.png' })
  await propsTab(page, 'shot')
  await page.screenshot({ path: 'node_modules/.e2e/k9b-shot.png' })
})

test("World's forms in Properties (K9c, D217 · proto03 19 §9): Make's form and the entity's facts are the Entity tab, the column takes the width; a picked creation shows the Asset tab and Back to … the Entity tab again; Clay's Build puts the builder in the Entity tab", async ({ page }) => {
  const img = await freePicture()
  const name = `Prop ${Date.now().toString(36)}`
  const prof = await api<{ id: string }>('POST', '/story/profiles', { name, cls: 'character', hero_asset_id: img, appearance: 'a courier in a yellow coat' })
  await openShell(page, `world/character/${prof.id}/v1`)
  const props = page.locator('[data-testid="properties"][data-place="world"]')
  await expect(props).toHaveAttribute('data-tab', 'entity')
  await expect(page.locator('[data-testid="world-layer"]')).toHaveClass(/w-props-wide/)
  await expect(page.locator('.w-left [data-testid="world-make"]')).toHaveCount(0)
  await expect(props.locator('[data-testid="world-entity"] [data-testid="world-make"]')).toBeVisible()          // the Make form, moved
  await expect(props.locator('[data-testid="world-entity"] [data-testid="world-inspector"]')).toContainText(name)  // then the facts
  await page.screenshot({ path: 'node_modules/.e2e/k9c-make.png' })
  // a picked creation: the Asset tab; Back to … lets it go
  await page.locator(".w-tile").first().click()                                                                  // the hero, in its bin
  await expect(props).toHaveAttribute('data-tab', 'asset')
  await expect(props.locator('.props-tabs button')).toHaveText(['Entity', 'Asset', 'Bin'])
  await props.locator('button', { hasText: `Back to ${name}` }).click()
  await expect(props).toHaveAttribute('data-tab', 'entity')
  // Clay's Build: the builder is the Entity tab
  await page.locator('.w-mode button[data-mode="clay"]').click()
  const clay = page.locator('[data-testid="properties"][data-place="world.clay.build"]')
  await expect(clay.locator('[data-testid="world-clay-builder"]')).toBeVisible()
  await expect(page.locator('.w-left [data-testid="world-clay-builder"]')).toHaveCount(0)
  await page.screenshot({ path: 'node_modules/.e2e/k9c-build.png' })
})

test("the command search (K9e · proto03 19 §3): a box in the top bar — a click opens the list, words narrow it, a row says where the command lives with the mouse; a click on Add camera adds one to the scene and closes the list", async ({ page }) => {
  const { stage } = await clayShot(page, 'Search')
  const cams = async () => (await api<{ cameras: unknown[] }>('GET', `/stages/${stage}`)).cameras.length
  const n = await cams()
  const box = page.locator('header.top [data-testid="command-search"]')
  await box.locator('input').click()
  await expect(box.locator('.cmd-search-list .item').first()).toBeVisible()                                     // a click: the reach of Clay and the global ones
  await box.locator('input').fill('add camera')
  const row = box.locator('.cmd-search-list .item[data-cmd="stage.camera.add"]')
  await expect(row.locator('.where')).toHaveText('Clay · the column, right-click')                              // where it lives (D32)
  await page.screenshot({ path: 'node_modules/.e2e/k9e-search.png' })
  await row.click()
  await expect.poll(cams, { timeout: 15_000 }).toBe(n + 1)
  await expect(box.locator('.cmd-search-list')).toHaveCount(0)
  // JF4 (review J11): opened again, then a press on the viewport — the list closes and the global keys are the app's again
  await box.locator('input').click()
  await expect(box.locator('.cmd-search-list')).toBeVisible()
  await page.locator('canvas.stage-canvas').click({ position: { x: 60, y: 420 } })                            // open floor, left of the list
  await expect(box.locator('.cmd-search-list')).toHaveCount(0)
  await page.keyboard.press('Control+1')
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^World/)
})

test("adjust last (K9f · proto03 19 §4): a set's Fill ▶ remembered — on another place the foot of Properties says Last: Fill ▶ · the first place's set; unfolded, a value changed and its ▶ fills that place again (new textures, the value kept on it)", async ({ page }) => {
  test.setTimeout(240_000)
  const tag = Date.now().toString(36)
  type Face = { id: string; baked_asset_id: string | null; texture_asset_id: string | null; filled: boolean }
  type ProfileLite = { id: string; versions: { id: string; place_set: { faces: Face[] } | null; set_run: { fill_expand?: number } | null }[] }
  const name = `Adjust street ${tag}`
  const place = await api<ProfileLite>('POST', '/story/profiles', { name, cls: 'place', appearance: 'a narrow street of brick houses' })
  const other = await api<ProfileLite>('POST', '/story/profiles', { name: `Empty field ${tag}`, cls: 'place', appearance: 'an empty field' })
  const v0 = async () => (await api<ProfileLite>('GET', `/story/profiles/${place.id}`)).versions[0]
  await openLibrary(page, 'place', place.id)
  const sec = page.locator('section.place-set')
  await sec.locator('.set-starter button', { hasText: /^A street/ }).click()                             // proto04_world WP17: a button in sight, not a menu
  await expect.poll(async () => (await v0()).place_set?.faces.filter((f) => f.baked_asset_id).length ?? 0, { timeout: 30_000 }).toBe(6)
  await expect(page.locator('[data-testid="adjust-last"]')).toHaveCount(0)                                   // nothing run yet
  await sec.locator('button', { hasText: /^Fill what the picture never saw/ }).click()
  await expect.poll(async () => (await v0()).place_set?.faces.filter((f) => f.filled).length ?? 0, { timeout: 120_000 }).toBe(6)
  await expect(page.locator('[data-testid="adjust-last"]')).toHaveCount(0)                                   // its form is on screen: no foot
  const before = (await v0()).place_set!.faces.map((f) => f.texture_asset_id)
  // another place: the foot remembers the first one's Fill
  await openLibrary(page, 'place', other.id)
  const foot = page.locator('[data-testid="adjust-last"]')
  await expect(foot).toContainText(`Last: Fill ▶ · ${name}'s set`)
  await foot.locator('.adjust-head .link').click()
  const expand = foot.locator('[data-field="fill_expand"] input')
  const was = Number(await expand.inputValue())
  await expand.fill(String(was + 4)); await expand.press('Enter')
  await expect.poll(async () => (await v0()).set_run?.fill_expand ?? null, { timeout: 10_000 }).toBe(was + 4)   // kept on the first place
  await page.screenshot({ path: 'node_modules/.e2e/k9f-adjust.png' })
  await foot.locator('button.adjust-redo').click()                                                        // JF4: adjust.redo (RQ6)
  await expect.poll(async () => (await v0()).place_set!.faces.filter((f, i) => f.texture_asset_id && f.texture_asset_id !== before[i]).length, { timeout: 120_000 }).toBe(6)   // a new take on each face
  expect((await api<ProfileLite>('GET', `/story/profiles/${other.id}`)).versions[0].place_set).toBeNull()        // the open place untouched
})

test("PO6 (F10, proto02 08 §7.18): the shot's colour — Grade the shot ▶ makes the Colour layer at the top with Lumetri Color (its look and LUT dials), picked where it is the next time; Match to ▾ lists the other shot (its clip) and writes a Levels (Individual Controls) on the Colour layer, updated on a second match", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  type V = { versions: { clip_id: string | null }[] }
  const shotWithTake = async (title: string): Promise<string> => {
    const s = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title, scene: 'new' })
    await api('PATCH', `/story/shots/${s.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${s.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
    await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(s.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `${title} ${tag}` }, stage: false,
      origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: s.shot_id, version: 'v1' } } })
    await expect.poll(async () => (await api<V>('GET', `/story/shots/${s.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
    return s.shot_id
  }
  const a = await shotWithTake(`Gate ${tag}`), b = await shotWithTake(`Quay ${tag}`)
  const fid = (await api<{ id: string }>('POST', '/finals/from-take', { shot_id: a, version: 'v1' })).id
  await api('POST', `/finals/${fid}/composition`)
  await openShell(page, `post/${a}`)
  await expect(page.locator('.final-viewer img.final-frame')).toBeVisible({ timeout: 20_000 })
  await section(page, 'colour')
  const col = page.locator('[data-testid="final-colour"]')
  await expect(col.locator('[data-grade]')).toContainText('none yet')
  await col.locator('button[data-grade-shot]').click()
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  await expect(lanes.first().locator('.lane-name')).toHaveText('Colour', { timeout: 15_000 })                      // the top of the stack
  const insp = page.locator('[data-testid="post-inspector"]')
  await expect(insp).toContainText('Colour')                                                                        // picked
  const lumetri = insp.locator('li.comp-effect[data-name="Lumetri Color"]')
  await expect(lumetri).toBeVisible({ timeout: 15_000 })
  await expect(lumetri.locator('.dial[data-param$="/creative/look"] select')).toBeVisible()                        // PO6a: the look, its strength, the LUT
  await expect(lumetri.locator('.dial[data-param$="/creative/lookIntensity"]')).toBeVisible()
  await expect(lumetri.locator('.dial[data-param$="/basicCorrection/inputLutFile"]')).toBeVisible()
  await lumetri.locator('.dial[data-param$="/creative/look"] select').selectOption({ label: 'EC Teal & Orange' })
  await expect(lumetri.locator('.dial[data-param$="/creative/look"] select')).toHaveValue('5', { timeout: 10_000 })
  await expect(col.locator('[data-grade]')).toContainText('the Colour layer')
  const n = await lanes.count()
  await lanes.last().locator('.lane-name').click()
  await col.locator('button[data-grade-shot]').click()                                                              // there already: picked, nothing made
  await expect(insp.locator('li.comp-effect[data-name="Lumetri Color"]')).toBeVisible({ timeout: 10_000 })
  expect(await lanes.count()).toBe(n)
  // PO6b: Match to ▾ — the other shot, offered by its clip; a Levels (Individual Controls) on the Colour layer, the same one on a second match
  const pick = col.locator('select[data-match-to]')
  await expect(pick.locator('option', { hasText: `Quay ${tag} · its clip` })).toHaveCount(1, { timeout: 10_000 })
  await expect(pick.locator('option', { hasText: `Gate ${tag}` })).toHaveCount(0)
  await pick.selectOption(b)
  const levels = insp.locator('li.comp-effect[data-name="Levels (Individual Controls)"]')
  await expect(levels).toBeVisible({ timeout: 15_000 })
  await expect(levels.locator('.dial[data-param$="/red/redGamma"]')).toBeVisible()
  await expect(page.locator('.toast', { hasText: `Matched to Quay ${tag}` })).toBeVisible()
  await expect(insp.locator('.fx-match select[data-match-to]')).toBeVisible()                                      // also on the Colour layer's Effects
  await page.screenshot({ path: 'node_modules/.e2e/po6-colour.png' })
  await levels.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'node_modules/.e2e/po6-dials.png' })
  await insp.locator('.fx-match select[data-match-to]').selectOption(b)
  await expect(levels).toHaveCount(1)
  await expect.poll(async () => (await api<{ properties: { path: string }[] }>('GET', `/finals/${fid}/composition/layers/${(await api<{ items: { id: number; name: string }[] }>('GET', `/finals/${fid}/composition/layers`)).items.find((l) => l.name === 'Colour')!.id}`))
    .properties.filter((p) => p.path.endsWith('/red/redGamma')).length, { timeout: 10_000 }).toBe(1)
})

test("PO4b (D224): Widen — room beyond the frame: the frame shrinks while the room is set, the edges dragged out (even, then one side on its own), run over everything below; the step is a layer bigger than the frame, placed so the picture lines up", async ({ page }) => {
  test.setTimeout(240_000)
  const tag = Date.now().toString(36)
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  const s = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Wide ${tag}`, scene: 'new' })
  await api('PATCH', `/story/shots/${s.shot_id}`, { revision: (await api<{ revision: number }>('GET', `/story/shots/${s.shot_id}`)).revision, versions: [{ id: 'v1', method: 'start_still' }] })
  await api('POST', '/jobs', { recipe: { kind: 'i2v', model_id: caps.defaults.i2v, start_asset: await clayStart(s.shot_id), width: 832, height: 480, frames: 9, fps: 16, prompt_text: `wide ${tag}` }, stage: false,
    origin: { suite: 'story', surface: 'for_shot', payload: { shot_id: s.shot_id, version: 'v1' } } })
  await expect.poll(async () => (await api<{ versions: { clip_id: string | null }[] }>('GET', `/story/shots/${s.shot_id}`)).versions[0].clip_id, { timeout: 60_000 }).toBeTruthy()
  const fid = (await api<{ id: string }>('POST', '/finals/from-take', { shot_id: s.shot_id, version: 'v1' })).id
  await api('POST', `/finals/${fid}/composition`)
  await openShell(page, `post/${s.shot_id}`)
  await expect(page.locator('.final-viewer img.final-frame')).toBeVisible({ timeout: 20_000 })
  const lanes = page.locator('[data-testid="post-viewer"] .tl-row.lane')
  const insp = page.locator('[data-testid="post-inspector"]')
  await lanes.last().locator('.lane-name').click()
  if (!(await insp.locator('.layer-editor').count())) await lanes.last().locator('.lane-name').click()
  await insp.locator('.layer-editor .segmented button', { hasText: 'Passes' }).click()
  await insp.locator('.segmented[data-scope] button', { hasText: 'everything below' }).click()
  await insp.locator('.pass-tile[data-pass="widen"]').click()
  await expect(page.locator('.final-viewer .frame-box.widening')).toHaveCount(1)                                    // the frame at half size meanwhile
  await expect(insp.locator('.widen-line')).toContainText('drag the edges')
  const right = page.locator('.final-viewer .widen-handle[data-widen-side="right"]')
  const box = async () => (await right.boundingBox())!
  let hb = await box()
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down()
  await page.mouse.move(hb.x + hb.width / 2 + 60, hb.y + hb.height / 2, { steps: 6 }); await page.mouse.up()
  const even = (await insp.locator('.widen-line').getAttribute('data-widen'))!.split(',').map(Number)
  expect(even[0]).toBe(even[2]); expect(even[1]).toBe(even[3]); expect(even[0]).toBeGreaterThan(0)                   // even: every side with it
  await insp.locator('.widen-line input[data-widen-even]').uncheck()
  hb = await box()
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down()
  await page.mouse.move(hb.x + hb.width / 2 + 400, hb.y + hb.height / 2, { steps: 8 }); await page.mouse.up()     // far out: held at half the frame across
  const own = (await insp.locator('.widen-line').getAttribute('data-widen'))!.split(',').map(Number)
  expect(own[2]).toBeGreaterThan(even[2]); expect(own[0] + own[2]).toBeLessThanOrEqual(416 + 1)
  await expect(insp.locator('.widen-line')).toContainText('+50 % across')
  await page.screenshot({ path: 'node_modules/.e2e/po4b-widen-set.png' })
  await insp.locator(`input[aria-label="the pass's words"]`).fill('the alley goes on')
  await insp.locator('.verbs button[title^="Run the pass"]').click()
  type J = { items: { kind: string; status: string; error?: string | null; recipe: { preset?: string; widen?: number[] } }[] }
  await expect.poll(async () => (await api<J>('GET', '/jobs')).items.find((j) => j.kind === 'layer_pass' && j.recipe.preset === 'widen' && j.recipe.widen?.join() === own.join())?.status, { timeout: 90_000 }).toBe('done')
  await expect(page.locator('[data-testid="post-viewer"] .tl-row.lane[data-processing="true"] .lane-name').first()).toContainText('Widen', { timeout: 15_000 })
  type L = { items: { id: number; name: string }[] }
  const step = (await api<L>('GET', `/finals/${fid}/composition/layers`)).items.find((l) => l.name.startsWith('Processed · Widen'))!
  const props = Object.fromEntries((await api<{ properties: { path: string; value: number[] }[] }>('GET', `/finals/${fid}/composition/layers/${step.id}`)).properties.map((p) => [p.path, p.value]))
  const [l, t, r, b] = own, cw = 832 + l + r, ch = 480 + t + b
  expect(props['transform/anchor'].slice(0, 2)).toEqual([cw / 2, ch / 2])
  expect(props['transform/position'].slice(0, 2)).toEqual([cw / 2 - l, ch / 2 - t])                                   // the picture on the frame, the room beyond it
  await lanes.first().locator('.lane-name').click()
  await page.screenshot({ path: 'node_modules/.e2e/po4b-widen-step.png' })
})

test('smooth and held keys (CV1, D242; D254): new keys smooth, a key eased or held from its right-click and the toolbar, Key between at the playhead, a key keyed again keeps its way', async ({ page }) => {
  await clayShot(page, 'Smooth keys test')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Doc = { name: string; keyframes: { camera: Record<string, { frame: number; ease: string }[]> } }
  const camKeys = async () => (Object.values((await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Smooth keys test')!.keyframes?.camera ?? {})[0] ?? [])
    .map((k) => `${k.frame}:${k.ease}`)
  const tl = page.locator('.stage-timeline')
  const camRow = tl.locator('.tl-row[data-row^="cam:"]')
  const at = async (f: number) => { await tl.locator('.frame-field').fill(String(f)); await tl.locator('.frame-field').dispatchEvent('change') }
  for (const f of [0, 20, 40]) { await at(f); await tl.locator('button', { hasText: /^Key camera$/ }).click() }
  await expect.poll(camKeys, { timeout: 10_000 }).toEqual(['0:smooth', '20:smooth', '40:smooth'])                // D254: new keys pass through smoothly
  // the key at 20 eased to a stop, from its diamond's right-click
  await camRow.locator('.tl-key').nth(1).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Ease into this key' }).click()
  await expect.poll(camKeys, { timeout: 10_000 }).toEqual(['0:smooth', '20:ease', '40:smooth'])
  // Key between at frame 10, from the toolbar: reached the way its gap's end is (eased)
  await at(10)
  await tl.locator('button[aria-label="Key between the keys around the playhead"]').click()
  await page.locator('.ctx-menu button.item', { hasText: 'Key between · 50 %' }).click()
  await expect.poll(camKeys, { timeout: 10_000 }).toEqual(['0:smooth', '10:ease', '20:ease', '40:smooth'])
  // the key at 40 held, from the toolbar's way menu
  await at(40)
  await tl.locator('button[aria-label="How the key at the playhead is reached"]').click()
  await page.locator('.ctx-menu button.item', { hasText: 'Hold until this key' }).click()
  await expect.poll(camKeys, { timeout: 10_000 }).toEqual(['0:smooth', '10:ease', '20:ease', '40:hold'])
  // keyed again at 20: still eased
  await at(20); await tl.locator('button', { hasText: /^Key camera$/ }).click()
  await expect(async () => {
    await camRow.locator('.tl-key').nth(2).click({ button: 'right' })
    await expect(page.locator('.ctx-menu button.item', { hasText: 'Ease into this key' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 10_000 })
  await page.screenshot({ path: 'node_modules/.e2e/cv1-ways.png' })
  await page.keyboard.press('Escape')
  await expect.poll(camKeys, { timeout: 10_000 }).toEqual(['0:smooth', '10:ease', '20:ease', '40:hold'])
})

test('motion trails (CV2, D243): a figure keyed at two frames shows its right hand\'s trail from the Pose section; a key dot dragged re-poses that key by the reach, a click goes to its frame (Clay)', async ({ page }) => {
  await clayShot(page, 'Trail test')
  await addCharacter(page)                                                                       // a figure, selected (U18)
  type Doc = { name: string; objects: { id: string; kind: string }[]; keyframes: { objects: Record<string, { frame: number; pose: { joints: Record<string, number[]> } | null }[]> } }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Trail test')!
  type Hooks = { setFrame: (f: number) => void; applyPose: (id: string, p: string) => void; keyObject: (id: string) => void; select: (id: string) => void
    trailDot: (f: number) => [number, number] | null; trailPoints: () => number; state: () => { frame: number } }
  await expect.poll(async () => (await doc()).objects.find((o) => o.kind === 'mannequin')?.id ?? null, { timeout: 10_000 }).not.toBeNull()
  const fid = (await doc()).objects.find((o) => o.kind === 'mannequin')!.id
  for (const [f, pose] of [[0, 'stand'], [40, 'wave']] as const) {
    await page.evaluate(([id, fr, p]) => { const h = (window as unknown as { __loom2Stage: Hooks }).__loom2Stage; h.select(id); h.setFrame(fr); h.applyPose(id, p); h.keyObject(id) }, [fid, f, pose] as const)
  }
  await expect.poll(async () => ((await doc()).keyframes?.objects?.[fid] ?? []).map((k) => k.frame), { timeout: 10_000 }).toEqual([0, 40])
  await section(page, 'motion')
  await page.locator('[data-testid="pose-trail"] button[aria-label="Show a motion trail"]').click()
  await page.locator('.ctx-menu button.item', { hasText: 'Show the trail of the right hand' }).click()
  await expect(page.locator('[data-testid="pose-trail"]')).toHaveAttribute('data-end', 'r_hand')
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.trailPoints()), { timeout: 10_000 }).toBeGreaterThan(40)
  const before = JSON.stringify(((await doc()).keyframes.objects[fid].find((k) => k.frame === 40)?.pose?.joints) ?? {})
  const dot = (await page.evaluate(() => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.trailDot(40)))!
  expect(dot).not.toBeNull()
  await page.screenshot({ path: 'node_modules/.e2e/cv2-trail.png' })
  await page.mouse.move(dot[0], dot[1]); await page.mouse.down()
  await page.mouse.move(dot[0] - 40, dot[1] + 30, { steps: 8 }); await page.mouse.up()
  await expect.poll(async () => JSON.stringify(((await doc()).keyframes.objects[fid].find((k) => k.frame === 40)?.pose?.joints) ?? {}), { timeout: 10_000 }).not.toBe(before)
  const j = (await doc()).keyframes.objects[fid].find((k) => k.frame === 40)!.pose!.joints
  expect(j.r_shoulder && j.r_elbow).toBeTruthy()                                                  // the right arm's two turns, by the reach
  // a click on the dot at 0 goes there
  await page.evaluate(() => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.setFrame(20))
  const d0 = (await page.evaluate(() => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.trailDot(0)))!
  await page.mouse.click(d0[0], d0[1])
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hooks }).__loom2Stage.state().frame)).toBe(0)
})

test("curves for figures (CV3, D244): a keyed figure's place, turn and joint in the Curves view — a key dragged in value, made smooth from its right-click, its tangent handle dragged (Clay)", async ({ page }) => {
  await clayShot(page, 'Curves test')
  await addCharacter(page)
  type Key = { frame: number; ease: string; transform: { pos: number[] }; tangents?: { in: number; out: number } }
  type Doc = { name: string; objects: { id: string; kind: string; transform: { pos: number[]; rot: number[]; scale: number[] } }[]; keyframes: { objects: Record<string, Key[]> } }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Curves test')!
  type Hooks = { setFrame: (f: number) => void; keyObject: (id: string) => void; select: (id: string) => void; setTransform: (id: string, t: { pos: number[]; rot: number[]; scale: number[] }) => void }
  await expect.poll(async () => (await doc()).objects.find((o) => o.kind === 'mannequin')?.id ?? null, { timeout: 10_000 }).not.toBeNull()
  const fid = (await doc()).objects.find((o) => o.kind === 'mannequin')!.id
  for (const [f, xx] of [[0, 0], [20, 1], [40, 3]] as const) {
    await page.evaluate(([id, fr, px]) => { const h = (window as unknown as { __loom2Stage: Hooks }).__loom2Stage; h.select(id); h.setFrame(fr); h.setTransform(id, { pos: [px, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }); h.keyObject(id) }, [fid, f, xx] as const)
  }
  const keys = async () => (await doc()).keyframes?.objects?.[fid] ?? []
  await expect.poll(async () => (await keys()).map((k) => `${k.frame}:${k.transform.pos[0]}`), { timeout: 10_000 }).toEqual(['0:0', '20:1', '40:3'])
  const tl = page.locator('.stage-timeline')
  await tl.locator('button', { hasText: /^Curves$/ }).click()
  const fc = page.locator('[data-testid="figure-curves"]')
  await expect(fc.locator('[data-band]')).toHaveCount(4)                                          // place x, y, z and the turn (no joint picked)
  const band = fc.locator('[data-band="pos.0"]')
  // the keys at 20 and 40 made smooth from their right-click
  for (const f of [20, 40]) {
    await band.locator(`circle[data-key="${f}"]`).click({ button: 'right' })
    await page.locator('.ctx-menu button.item', { hasText: 'Smooth through this key' }).click()
  }
  await expect.poll(async () => (await keys()).map((k) => k.ease), { timeout: 10_000 }).toEqual(['smooth', 'smooth', 'smooth'])   // D254: new keys smooth
  // the key at 20 dragged up in value
  const k20 = (await band.locator('circle[data-key="20"]').boundingBox())!
  await page.mouse.move(k20.x + k20.width / 2, k20.y + k20.height / 2); await page.mouse.down()
  await page.mouse.move(k20.x + k20.width / 2, k20.y + k20.height / 2 - 12, { steps: 4 }); await page.mouse.up()
  await expect.poll(async () => (await keys()).find((k) => k.frame === 20)?.transform.pos[0] ?? 1, { timeout: 10_000 }).toBeGreaterThan(1.05)
  // its out handle dragged down: the motion leaves it less steeply (a weight under 1)
  const h = band.locator('rect[data-tangent="20:out"]')
  await expect(h).toBeVisible()
  const hb = (await h.boundingBox())!
  await page.screenshot({ path: 'node_modules/.e2e/cv3-curves.png' })
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down()
  await expect(fc).toHaveAttribute('data-drag', 'tan')
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 6, { steps: 4 }); await page.mouse.up()
  await expect(fc).toHaveAttribute('data-drag', '')
  await expect.poll(async () => (await keys()).find((k) => k.frame === 20)?.tangents?.out ?? 1, { timeout: 10_000 }).toBeLessThan(0.95)
})

test("gap words (WG1, D245): a clip from pictures held at frames has a line for each gap — saved on the node, joined in order into what the model reads (Clay's Draft)", async ({ page }) => {
  const tag = Date.now().toString(36)
  const pic = await freePicture(tag)
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Gaps ${tag}`, scene: 'new' })
  await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
  await page.locator('[data-testid="draft-none"] [data-starter="empty"] .d-starter-go').click()
  await expect(page.locator('[data-testid="draft-empty-graph"]')).toBeVisible()
  const shot = (await api<{ items: { id: string; versions: { draft_graph_id: string | null }[] }[] }>('GET', '/story/shots')).items.find((x) => x.id === a.shot_id)!
  const gid = shot.versions[0].draft_graph_id!
  const g = await api<{ revision: number }>('GET', `/graphs/${gid}`)
  const caps = await api<{ defaults: { i2v: string } }>('GET', '/capabilities')
  await api('PUT', `/graphs/${gid}`, { base: g.revision, graph: { ...g, nodes: [
    { id: 'still', kind: 'picture_asset', props: { asset_id: pic } },
    { id: 'mid', kind: 'picture_asset', props: { asset_id: pic } },
    { id: 'clip', kind: 'picture_to_clip', props: { model_id: caps.defaults.i2v, frames: 97, prompt_text: `A woman ${tag}.` },
      inputs: { start: { node: 'still', out: 'out' }, 'key:40': { node: 'mid', out: 'out' } } },
  ] } })
  await page.locator('[data-testid="draft-stack"] .d-item[data-id="clip"]').click()
  const gaps = page.locator('[data-testid="draft-inspector"] [data-testid="gap-words"]')
  await expect(gaps.locator('.d-gap')).toHaveCount(2)
  await expect(gaps.locator('.d-gap small')).toHaveText(['0 → 40', '40 → 96'])
  await gaps.locator('input[data-gap="0"]').fill('she rises slowly'); await gaps.locator('input[data-gap="0"]').blur()
  await gaps.locator('input[data-gap="1"]').fill('she points at the door.'); await gaps.locator('input[data-gap="1"]').blur()
  const props = async () => (await api<{ nodes: { id: string; props: Record<string, unknown> }[] }>('GET', `/graphs/${gid}`)).nodes.find((n) => n.id === 'clip')?.props
  await expect.poll(async () => (await props())?.gap_words, { timeout: 10_000 }).toEqual(['she rises slowly', 'she points at the door.'])
  await page.screenshot({ path: 'node_modules/.e2e/wg1-gap-words.png' })
  // the plan's recipe for the clip reads the joined words (what the model is sent)
  const plan = await api<{ nodes: { id: string; recipe?: { prompt_text?: string } | null }[] }>('GET', `/graphs/${gid}/plan`)
  const r = plan.nodes.find((n) => n.id === 'clip')?.recipe
  if (r) expect(r.prompt_text).toBe(`A woman ${tag}. First, she rises slowly. Then, she points at the door.`)
})

test('lanes on Clay\'s timeline (D247): a figure\'s group with its lanes, a skeleton lane added from Lanes ▾ and keyed, the group folded into one row, a lane hidden and shown, deleted with its keys after asking', async ({ page }) => {
  await clayShot(page, 'Lanes test')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  const who = await addCharacter(page)                                                           // a figure, selected (U18)
  type Doc = { name: string; objects: { id: string; kind: string }[]; keyframes: { objects: Record<string, { frame: number }[]>; skeleton?: Record<string, { frame: number }[]> }
    lanes: { hidden: string[]; collapsed: string[]; added: string[] } }
  const doc = async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Lanes test')!
  await expect.poll(async () => (await doc()).objects.find((o) => o.kind === 'mannequin')?.id ?? null, { timeout: 10_000 }).not.toBeNull()
  const fid = (await doc()).objects.find((o) => o.kind === 'mannequin')!.id
  const tl = page.locator('.stage-timeline')
  await expect(tl.locator(`.tl-row[data-row="obj:${fid}"]`)).toContainText(who.name)            // one lane: one row, named by the figure
  // a skeleton lane added for the selected figure, from the timeline's Lanes ▾
  await tl.locator('button[aria-label="Lanes"]').click()
  await page.locator('.ctx-menu .item.sub', { hasText: `Add a lane for ${who.name}` }).hover()
  await page.locator('.ctx-menu button.item', { hasText: `${who.name} · skeleton` }).click()
  await expect.poll(async () => (await doc()).lanes?.added ?? [], { timeout: 10_000 }).toEqual([`skl:${fid}`])
  const head = tl.locator(`.tl-row[data-row="grp:g:${fid}"]`)
  await expect(head).toContainText(who.name)                                                    // now a header with its lanes under it
  await expect(tl.locator(`.tl-row.tl-sub[data-row="obj:${fid}"]`)).toContainText('pose & place')
  const skl = tl.locator(`.tl-row.tl-sub[data-row="skl:${fid}"]`)
  await skl.locator('.tl-keybtn').click()                                                       // the empty lane's own ◆: World's skeleton keyed here
  await expect.poll(async () => ((await doc()).keyframes.skeleton?.[fid] ?? []).map((k) => k.frame), { timeout: 10_000 }).toEqual([0])
  // folded into one row: its ticks the lanes' keys, the lanes gone; kept with the scene
  await head.locator('.tl-fold').click()
  await expect(tl.locator(`.tl-row.tl-sub[data-row="skl:${fid}"]`)).toHaveCount(0)
  await expect(head.locator('.tl-key.summary')).toHaveCount(1)
  await expect.poll(async () => (await doc()).lanes?.collapsed ?? [], { timeout: 10_000 }).toEqual([`g:${fid}`])
  await page.screenshot({ path: 'node_modules/.e2e/d247-folded.png' })
  await head.locator('.tl-fold').click()
  // hidden from its right-click; Lanes ▾ names it and shows it again
  await skl.locator('.tl-label').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Hide the lane' }).click()
  await expect(skl).toHaveCount(0)
  await tl.locator('button[aria-label="Lanes · 1 hidden"]').click()
  await page.locator('.ctx-menu button.item', { hasText: `Show ${who.name} · skeleton` }).click()
  await expect(skl).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/d247-lanes.png' })
  // deleted with its keys, after asking
  await skl.locator('.tl-label').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Delete the lane and its keys…' }).click()
  await page.locator('.modal.ask button.danger', { hasText: 'Delete' }).click()
  await expect.poll(async () => ((await doc()).keyframes.skeleton?.[fid] ?? []).length, { timeout: 10_000 }).toBe(0)
  await expect(skl).toHaveCount(0)
  await expect(tl.locator(`.tl-row[data-row="obj:${fid}"]`)).toContainText(who.name)            // one lane again: one row
})

test('shot keys in Clay (KY1, D246): taken at the playhead on their own lane and strip, untouched by Remove the keys at this frame, out of date when the clay at their frame changes, taken again, moved and removed after asking', async ({ page }) => {
  const { shot } = await clayShot(page, 'Shot keys test')
  await addCharacter(page)                                                                       // a figure, selected (U18)
  type Key = { id: string; frame: number; stamp: string; passes: Record<string, string> }
  const keys = async () => (await api<{ current: string; versions: { id: string; keys: Key[] }[] }>('GET', `/story/shots/${shot}`)).versions[0].keys
  type Doc = { name: string; objects: { id: string; kind: string }[] }
  await expect.poll(async () => (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Shot keys test')!.objects.find((o) => o.kind === 'mannequin')?.id ?? null, { timeout: 10_000 }).not.toBeNull()
  const fid = (await api<{ items: Doc[] }>('GET', '/stages')).items.find((s) => s.name === 'Shot keys test')!.objects.find((o) => o.kind === 'mannequin')!.id
  const tl = page.locator('.stage-timeline')
  const lane = tl.locator(`.tl-row[data-row="shk:${shot}"]`)
  await expect(lane).toContainText('Shot keys')                                                 // the lane, empty, at the top
  const at = async (f: number) => { await tl.locator('.frame-field').fill(String(f)); await tl.locator('.frame-field').dispatchEvent('change') }
  await at(0); await tl.locator('button', { hasText: /^Shot key$/ }).click()
  await expect.poll(async () => (await keys()).map((k) => k.frame), { timeout: 20_000 }).toEqual([0])
  await at(20); await lane.locator('.tl-keybtn').click()                                         // the lane's own ◆
  await expect.poll(async () => (await keys()).map((k) => k.frame), { timeout: 20_000 }).toEqual([0, 20])
  expect(Object.keys((await keys())[0].passes)).toContain('clay')
  await expect(lane.locator('.tl-key.shot-key')).toHaveCount(2)
  await expect(page.locator('[data-testid="shot-keys-strip"] .shot-key-card')).toHaveCount(2)
  await expect(page.locator('[data-testid="shot-keys-strip"] .shot-key-card img').first()).toBeVisible()
  // an animation key at 20, then Remove the keys at this frame: the shot key stays
  await tl.locator('button', { hasText: /^Key camera$/ }).click()
  await tl.locator('button[aria-label^="Remove the keys at this frame"]').click()
  await expect(lane.locator('.tl-key.shot-key')).toHaveCount(2)
  // the figure re-posed and keyed at 0: that key is out of date, the one at 20 too (the pose holds after the key)
  await page.evaluate(([id]) => { const h = (window as unknown as { __loom2Stage: { select: (i: string) => void; setFrame: (f: number) => void; applyPose: (i: string, p: string) => void; keyObject: (i: string) => void } }).__loom2Stage
    h.select(id); h.setFrame(0); h.applyPose(id, 'wave'); h.keyObject(id) }, [fid] as const)
  await expect(lane.locator('.tl-key.shot-key.stale').first()).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('[data-testid="shot-keys-strip"] .shot-key-card.stale').first()).toContainText('out of date')
  await page.screenshot({ path: 'node_modules/.e2e/ky1-shot-keys.png' })
  // taken again from its right-click: no longer out of date
  await page.locator('[data-testid="shot-keys-strip"] .shot-key-card[data-frame="0"]').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Take it again' }).click()
  await expect(page.locator('[data-testid="shot-keys-strip"] .shot-key-card[data-frame="0"]')).not.toHaveClass(/stale/, { timeout: 20_000 })
  // moved to the playhead, then removed after asking
  await at(30)
  await page.locator('[data-testid="shot-keys-strip"] .shot-key-card[data-frame="20"]').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Move this key to the playhead (frame 30)' }).click()
  await expect.poll(async () => (await keys()).map((k) => k.frame), { timeout: 10_000 }).toEqual([0, 30])
  await page.locator('[data-testid="shot-keys-strip"] .shot-key-card[data-frame="30"]').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Remove this shot key…' }).click()
  await page.locator('.modal.ask button.danger', { hasText: 'Remove' }).click()
  await expect.poll(async () => (await keys()).map((k) => k.frame), { timeout: 10_000 }).toEqual([0])
})

test('shot keys drawn and edited (KY2, D246): Draw the keys ▶ under the Still\'s form draws each clay key by its own job (the picture on its key, not the shot\'s still), Edit the key opens it in World\'s Edit and Use as the key\'s picture brings it back as a new version, an earlier picture used again', async ({ page }) => {
  const { shot } = await clayShot(page, 'Drawn keys test')
  await addCharacter(page)
  type Pic = { asset_id: string; kind: string }
  type Key = { id: string; frame: number; picture: string | null; pictures: Pic[] }
  const version = async () => (await api<{ versions: { frame_asset_id: string | null; key_seed: number | null; keys: Key[] }[] }>('GET', `/story/shots/${shot}`)).versions[0]
  const tl = page.locator('.stage-timeline')
  await tl.locator('button', { hasText: /^Shot key$/ }).click()
  await expect.poll(async () => (await version()).keys.length, { timeout: 20_000 }).toBe(1)
  const strip = page.locator('[data-testid="shot-keys-strip"]')
  await expect(strip.locator('.shot-key-card .cap')).toContainText('0 · clay')
  // Draw the keys ▶ at the Still's foot: one job, the fake engine answers, the picture lands on the key
  await fromStageIn(page)
  const draw = page.locator('[data-testid="draw-keys"]')
  await expect(draw).toHaveText(/Draw the keys ×1/)
  await expect(draw).toBeEnabled({ timeout: 15_000 })
  await draw.click()
  await expect.poll(async () => (await version()).keys[0].pictures.map((p) => p.kind), { timeout: 45_000 }).toEqual(['drawn'])
  const v1 = await version()
  expect(v1.keys[0].picture).toBe(v1.keys[0].pictures[0].asset_id)
  expect(v1.frame_asset_id).toBeNull()                                                          // not the shot's still
  const drawn = await api<{ lineage_kind: string; origin: { surface: string; payload: { key_id: string } }; params: { recipe: { seeds: number[] } } }>('GET', `/assets/${v1.keys[0].picture}`)
  expect(drawn.lineage_kind).toBe('stage-shot'); expect(drawn.origin.surface).toBe('shot_key'); expect(drawn.origin.payload.key_id).toBe(v1.keys[0].id)
  expect(v1.key_seed).toBeGreaterThan(0); expect(drawn.params.recipe.seeds).toEqual([v1.key_seed])     // D248: drawn with the shot's keys' seed, kept
  await page.locator('[data-testid="keys-seed"] button[aria-label="A new seed for the keys"]').click()
  await expect.poll(async () => (await version()).key_seed, { timeout: 10_000 }).not.toBe(v1.key_seed)
  await expect(strip.locator('.shot-key-card .cap')).toContainText('0 · drawn')
  await expect(page.locator('[data-testid="draw-keys"]')).toHaveCount(0)                       // every key drawn
  await page.screenshot({ path: 'node_modules/.e2e/ky2-drawn.png' })
  // Edit the key: World's Edit, then Use as the key's picture and back to Clay
  await strip.locator('.shot-key-card').first().click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Edit the key…' }).click()
  const back = page.locator('[data-testid="world-edit"] button', { hasText: /Use as the key's picture \(frame 0\) and back to Clay/ })
  await expect(back).toBeVisible({ timeout: 20_000 })
  await page.screenshot({ path: 'node_modules/.e2e/ky2-edit.png' })
  await back.click()
  await expect.poll(async () => (await version()).keys[0].pictures.map((p) => p.kind), { timeout: 20_000 }).toEqual(['drawn', 'edited'])
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 20_000 })            // back in the shot's Clay
  await expect(strip.locator('.shot-key-card .cap')).toContainText('0 · edited')
  // the drawn picture used again from Its pictures
  await strip.locator('.shot-key-card').first().click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'Its pictures' }).hover()
  await page.locator('.ctx-menu button.item', { hasText: '1 · drawn' }).click()
  await expect.poll(async () => { const k = (await version()).keys[0]; return k.picture === k.pictures[0].asset_id }, { timeout: 10_000 }).toBe(true)
  await expect(strip.locator('.shot-key-card .cap')).toContainText('0 · drawn')
})

test('a draft from the shot keys (KY3, D246, D241; KY4a, D250): From keys on the Shot keys lane makes a Draft reading the shot\'s keys live (one Shot keys node into Picture to clip, a line of words for each gap it holds); a key moved turns the clip stale; with the clay\'s depth (asked: the draft is replaced) Clip from depth on the scene\'s depth sequence', async ({ page }) => {
  const { shot, stage } = await clayShot(page, 'From keys test')
  await addCharacter(page)
  type Node = { id: string; kind: string; inputs: Record<string, { node: string }>; props: Record<string, unknown> }
  const version = async () => (await api<{ versions: { draft_graph_id: string | null; keys: { frame: number }[] }[] }>('GET', `/story/shots/${shot}`)).versions[0]
  const graph = async () => { const g = (await version()).draft_graph_id; return g ? (await api<{ nodes: Node[] }>('GET', `/graphs/${g}`)).nodes : [] }
  const tl = page.locator('.stage-timeline')
  const at = async (f: number) => { await tl.locator('.frame-field').fill(String(f)); await tl.locator('.frame-field').dispatchEvent('change') }
  for (const f of [0, 30]) { await at(f); await tl.locator('button', { hasText: /^Shot key$/ }).click(); await expect.poll(async () => (await version()).keys.length, { timeout: 20_000 }).toBe(f ? 2 : 1) }
  const lane = tl.locator(`.tl-row[data-row="shk:${shot}"]`)
  await lane.locator('.tl-label').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^From keys$/ }).click()
  await expect.poll(async () => (await graph()).map((n) => n.kind).sort(), { timeout: 20_000 }).toEqual(['picture_to_clip', 'shot_keys'])
  const clip = (await graph()).find((n) => n.kind === 'picture_to_clip')!
  expect(clip.inputs.keys.node).toBe('keys'); expect(clip.inputs.start).toBeUndefined()
  await expect(page.locator('[data-testid="clay-shot"]')).toBeVisible({ timeout: 10_000 })             // Clay's Draft shows it
  type PlanNode = { id: string; held?: number[]; keys?: { frame: number }[]; fingerprint: string }
  const gid = (await version()).draft_graph_id!
  const plan = async () => (await api<{ nodes: PlanNode[] }>('GET', `/graphs/${gid}/plan`)).nodes
  await expect.poll(async () => (await plan()).find((n) => n.id === 'clip')?.held, { timeout: 10_000 }).toEqual([30])
  // the Shot keys node lists the keys it reads; the clip a line of words for each gap it holds
  await page.locator('[data-testid="draft-stack"] .d-item[data-id="keys"]').click()
  await expect(page.locator('[data-testid="draft-keys"] .d-key-row')).toHaveCount(2)
  await page.screenshot({ path: 'node_modules/.e2e/ky4a-shot-keys.png' })
  await page.locator('[data-testid="draft-stack"] .d-item[data-id="clip"]').click()
  await expect(page.locator('[data-testid="gap-words"] input')).toHaveCount(2)
  // a key moved on the timeline: the clip's fingerprint changes (its takes would turn stale)
  const before = (await plan()).find((n) => n.id === 'clip')!.fingerprint
  const v = await api<{ id: string; versions: { id: string; keys: { id: string; frame: number }[] }[] }>('GET', `/story/shots/${shot}`)
  const k30 = v.versions[0].keys.find((k) => k.frame === 30)!
  await api('PATCH', `/story/shots/${shot}/versions/${v.versions[0].id}/keys/${k30.id}`, { frame: 40 })
  await expect.poll(async () => (await plan()).find((n) => n.id === 'clip')?.held, { timeout: 10_000 }).toEqual([40])
  expect((await plan()).find((n) => n.id === 'clip')!.fingerprint).not.toBe(before)
  // with the clay's depth: D260 — added beside the draft's nodes (its taken ids renamed), not in their place; the depth sequence rendered first
  await page.locator('button', { hasText: /^Scene$/ }).first().click()
  await lane.locator('.tl-label').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: "From keys, with the clay's depth" }).click()
  await expect.poll(async () => (await graph()).map((n) => n.kind).sort(), { timeout: 60_000 }).toEqual(['clip_from_depth', 'picture_to_clip', 'scene_sequence', 'shot_keys', 'shot_keys'])
  const guided = (await graph()).find((n) => n.kind === 'clip_from_depth')!
  expect(guided.inputs.guide.node).toBe('depth_sequence'); expect(guided.inputs.keys.node).toBe('from_keys_depth_keys')
  // KY4c: the camera moved — the Scene sequence node says the blocking changed; Render the stale renders it in Clay first, then runs
  const gid2 = (await version()).draft_graph_id!
  type SeqNode = { id: string; why?: string | null }
  const seqWhy = async () => ((await api<{ nodes: SeqNode[] }>('GET', `/graphs/${gid2}/plan`)).nodes.find((n) => n.id === 'depth_sequence')?.why ?? '')
  await expect.poll(seqWhy, { timeout: 10_000 }).toBe('')
  const sd = await api<{ cameras: { pos: number[] }[] } & Record<string, unknown>>('GET', `/stages/${stage}`)
  sd.cameras[0].pos = [sd.cameras[0].pos[0] + 1, sd.cameras[0].pos[1], sd.cameras[0].pos[2]]
  await api('PUT', `/stages/${stage}`, sd)
  await page.evaluate((id) => (window as unknown as { __loom2Stage: { open: (i: string) => Promise<void> } }).__loom2Stage.open(id), stage)
  await expect.poll(seqWhy, { timeout: 10_000 }).toContain('the blocking changed since the depth sequence was rendered (camera)')
  await page.locator('button', { hasText: /^Draft$/ }).first().click()
  await page.locator('[data-testid="draft-foot"] button', { hasText: /Render the stale/ }).first().click()
  await expect.poll(seqWhy, { timeout: 60_000 }).toBe('')
})

test("H3 holds a shot's keys (KY6, D278): picked on the clip of From keys once its licence is confirmed — the settings it does not use fold away, what runs is said (its frames, its rate, strengths not used), and the clip is made with a guide for the later key", async ({ page }) => {
  type Settings = { h3_licence_confirmed: boolean }
  const s0 = await api<Settings>('GET', '/settings')
  const tag = Date.now().toString(36)
  const pics = [await freePicture(`${tag}a`), await freePicture(`${tag}b`)]
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `H3 keys ${tag}`, scene: 'new' })
  const made = await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${a.shot_id}/versions/v1/draft`, {})
  const gid = made.versions[0].draft_graph_id
  try {
    await api('PUT', '/settings', { h3_licence_confirmed: true })
    type Caps = { i2v: { models: Record<string, { short: string }> } }
    const models = (await api<Caps>('GET', '/capabilities')).i2v.models
    const idOf = (short: string) => Object.entries(models).find(([, m]) => m.short === short)![0]
    const g = await api<{ revision: number }>('GET', `/graphs/${gid}`)
    await api('PUT', `/graphs/${gid}`, { base: g.revision, graph: { ...g, nodes: [
      { id: 'start', kind: 'picture_asset', props: { asset_id: pics[0] } }, { id: 'later', kind: 'picture_asset', props: { asset_id: pics[1] } },
      { id: 'clip', kind: 'picture_to_clip', props: { model_id: idOf('LTX'), frames: 25, fps: 25, width: 832, height: 480, preset: 'draft', prompt_text: `she rises ${tag}` },
        inputs: { start: { node: 'start', out: 'out' }, 'key:24': { node: 'later', out: 'out' } } },
    ] } })
    await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
    await page.locator('[data-testid="draft-stack"] .d-item[data-id="clip"]').click()
    const insp = page.locator('[data-testid="draft-inspector"]'), pick = insp.locator('[data-prop="model_id"]'), runs = insp.locator('[data-testid="draft-runs"]')
    await expect(pick).toHaveValue(idOf('LTX'))
    await expect(pick.locator('option', { hasText: 'holds no keys' }).first()).toBeDisabled()                // Wan takes none
    await expect(runs).toContainText('LTX: 25 frames at 25 fps')
    await expect(insp.locator('[data-testid="gap-words"] .d-gap small')).toHaveText(['0 → 24'])                // the later key ends the clip
    await pick.selectOption(idOf('H3'))
    // 25 frames would snap down to 22 and cut the key at 24 off: the next length up
    await expect(runs).toContainText('H3: 39 frames at 24 fps (1.6 s) · 832×480 · 8 steps')
    await expect(insp.locator('[data-testid="gap-words"] .d-gap small')).toHaveText(['0 → 24', '24 → 38'])      // the words' gaps are the clip's as it runs
    await expect(runs).toContainText('39 frames (25 asked)'); await expect(runs).toContainText('strengths are not used')
    const fold = insp.locator('[data-testid="draft-unused"]')
    await expect(fold.locator('summary')).toContainText('not used by H3')
    await expect(fold.locator('[data-prop="key_strength"]')).toBeHidden()
    await fold.locator('summary').click({ position: { x: 12, y: 8 } })
    await expect(fold.locator('[data-prop="key_strength"]')).toBeVisible()
    await expect(fold.locator('[data-prop="shift"]')).toBeVisible()
    await page.screenshot({ path: 'node_modules/.e2e/ky6-h3-keys.png' })
    await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
    await expect(page.locator('[data-testid="draft-stack"] .d-item[data-id="clip"]')).toHaveAttribute('data-state', 'done', { timeout: 60_000 })
    type Take = { outputs: Record<string, { clip_id: string }> }
    const take = (await api<{ nodes: { id: string; takes: Take[] }[] }>('GET', `/graphs/${gid}`)).nodes.find((n) => n.id === 'clip')!.takes[0]
    const clip = await api<{ frames: number; fps: number; beats: { frame: number; strength: number }[] }>('GET', `/clips/${take.outputs.out.clip_id}`)
    expect(clip).toMatchObject({ frames: 39, fps: 24, beats: [{ frame: 24, strength: 1 }] })
  } finally {
    await api('PUT', '/settings', { h3_licence_confirmed: s0.h3_licence_confirmed })
  }
})

test("Clip from references (KY7, D278): a shot with no still starts from pictures once the model's licence is confirmed — picked from World, the Bin and a drop, named, put in the words, moved and taken out with the words following; what the model reads is said, and the clip is handed on at the rate it was made", async ({ page }) => {
  type Settings = { h3_licence_confirmed: boolean }
  const s0 = await api<Settings>('GET', '/settings')
  const tag = Date.now().toString(36)
  const pics = [await freePicture(`${tag}a`), await freePicture(`${tag}b`), await freePicture(`${tag}c`)]
  const mara = await api<{ id: string }>('POST', '/story/profiles', { name: `Mara ${tag}`, cls: 'character', hero_asset_id: pics[0] })
  const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `References ${tag}`, scene: 'new' })
  type Node = { id: string; kind: string; props: { pictures?: { asset_id: string; name: string }[]; prompt_text?: string }; takes: { outputs: Record<string, { clip_id: string; meta: { rate: number; size: number[] } }> }[] }
  const gid = async () => (await api<{ versions: { draft_graph_id: string | null }[] }>('GET', `/story/shots/${a.shot_id}`)).versions[0].draft_graph_id
  const node = async () => (await api<{ nodes: Node[] }>('GET', `/graphs/${await gid()}`)).nodes[0]
  const said = async () => { const p = (await node()).props; return [(p.pictures ?? []).map((x) => pics.indexOf(x.asset_id)), p.prompt_text ?? ''] }
  try {
    await api('PUT', '/settings', { h3_licence_confirmed: false })
    await page.goto(`${appUrl()}#clay/shot/${a.shot_id}/draft`)
    const tile = page.locator('[data-starter="from_references"]')
    await expect(tile.locator('[data-need="its licence"]')).toContainText('tick it under Licences')
    await expect(tile.locator('.d-starter-go')).toBeDisabled()
    await tile.locator('[data-need="its licence"] button').click()                                            // the need's own way: Settings
    await page.locator('.modal input[aria-label^="confirm"][aria-label*="H3"]').check()
    await page.locator('.modal button', { hasText: /^Save/ }).click()
    await expect(tile.locator('.d-starter-go')).toBeEnabled({ timeout: 10_000 })
    await tile.locator('.d-starter-go').click()
    // the node is picked, its pictures asked for
    const insp = page.locator('[data-testid="draft-inspector"]'), refs = insp.locator('[data-testid="clip-references"]'), runs = insp.locator('[data-testid="draft-runs"]')
    await expect(refs).toContainText('Drop pictures here', { timeout: 10_000 })
    await expect(runs).toContainText('pick the pictures it is made from')
    // from World, with its name
    await refs.locator('button', { hasText: 'From World' }).click()
    await page.locator('.ctx-menu button.item', { hasText: `Mara ${tag}` }).click()
    await expect(refs.locator('.d-ref')).toHaveCount(1)
    await expect(refs.locator('[aria-label="what picture 1 shows"]')).toHaveValue(`Mara ${tag}`)
    // from the Bin's drawer
    await refs.locator('button', { hasText: 'From the Bin' }).click()
    await drawerHome(page, 'imports')
    const tileOf = (id: string) => page.locator(`.b-drawer .bin-grid .w-tile[data-id="${id}"]`)
    await tileOf(pics[1]).locator('.b-corner[aria-label="A picture the clip is made from"]').click()
    await expect(refs.locator('.d-ref')).toHaveCount(2)
    // dropped from it
    const from = (await tileOf(pics[2]).boundingBox())!, to = (await refs.boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2); await page.mouse.down()
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 - 12, { steps: 3 }); await page.mouse.move(to.x + to.width / 2, to.y + 20, { steps: 8 }); await page.mouse.up()
    await expect(refs.locator('.d-ref')).toHaveCount(3)
    // the words, a tag put at their end; a name typed and the picture moved at once: both hold, the tag follows
    const words = insp.locator('textarea[data-prop="prompt_text"]')
    await words.fill('She reads in the room of'); await words.press('End')
    await refs.locator('[aria-label="Put <Picture 2> in the words — picture 2"]').click()
    await expect.poll(said).toEqual([[0, 1, 2], 'She reads in the room of <Picture 2>'])
    await expect(refs.locator('.d-ref[data-ref="2"]')).toHaveAttribute('data-called', 'true')
    await refs.locator('[aria-label="what picture 3 shows"]').fill('a brass lamp')
    await refs.locator('[aria-label="Move up — picture 3"]').click()
    await expect.poll(said).toEqual([[0, 2, 1], 'She reads in the room of <Picture 3>'])
    expect((await node()).props.pictures!.map((x) => x.name)).toEqual([`Mara ${tag}`, 'a brass lamp', ''])
    await expect(insp.locator('[data-testid="draft-words"]')).toContainText(`<Picture 1> shows Mara ${tag}. <Picture 2> shows a brass lamp. She reads in the room of <Picture 3>`)
    // one taken out from its right-click: the later one counts down
    await refs.locator('.d-ref[data-ref="2"] img').click({ button: 'right' })
    await page.locator('.ctx-menu button.item', { hasText: 'Take it out' }).click()
    await expect.poll(said).toEqual([[0, 1], 'She reads in the room of <Picture 2>'])
    await insp.locator('[data-prop="frames"]').fill('39'); await insp.locator('[data-prop="frames"]').press('Enter')
    await expect(runs).toContainText('H3 references: 39 frames at 24 fps (1.6 s) · 864×480 · 4 steps')
    for (const k of ['reference_size', 'steps', 'turbo_strength', 'seed', 'width', 'height']) await expect(insp.locator(`[data-prop="${k}"]`)).toBeVisible()
    await page.screenshot({ path: 'node_modules/.e2e/ky7-references.png' })
    await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
    await expect(page.locator('[data-testid="draft-stack"] .d-item[data-id="clip"]')).toHaveAttribute('data-state', 'done', { timeout: 60_000 })
    const out = (await node()).takes[0].outputs.out
    expect(out.meta).toMatchObject({ rate: 24, size: [864, 480] })
    type Clip = { frames: number; fps: number; asset_id: string; start_asset?: string | null }
    const clip = await api<Clip>('GET', `/clips/${out.clip_id}`)
    expect(clip).toMatchObject({ frames: 39, fps: 24 })
    // it stands beside the draft's other ways too
    await expect(page.locator('[data-testid="draft-foot"] button', { hasText: 'Add a way' })).toBeVisible()
  } finally {
    await api('PUT', '/settings', { h3_licence_confirmed: s0.h3_licence_confirmed })
    await api('DELETE', `/story/profiles/${mara.id}`).catch(() => undefined)
  }
})

test('sketch keys for the clip (KY4b, D250): a sketch layer\'s keys drawn for the clip from its lane, a Sketch keys node picks the layer in Draft and reads them; a stroke changed makes them owed again', async ({ page }) => {
  const { shot, stage } = await clayShot(page, 'Sketch keys test')
  const STROKE = { points: [[0, 1, 0], [0.6, 1.3, 0], [0.9, 1.0, 0]], width: 6, colour: '#e8a33d' }
  const doc = await api<Record<string, unknown> & { revision: number }>('GET', `/stages/${stage}`)
  await api('PUT', `/stages/${stage}`, { ...doc, sketch: [{ id: 'sk1', name: 'Moves', colour: '#e8a33d', shown: true, keys: [{ frame: 0, strokes: [STROKE] }, { frame: 30, strokes: [STROKE, STROKE] }] }] })
  await page.evaluate((id) => (window as unknown as { __loom2Stage: { open: (i: string) => Promise<void> } }).__loom2Stage.open(id), stage)
  const tl = page.locator('.stage-timeline')
  const lane = tl.locator('.tl-row[data-row="skt:sk1"]')
  await expect(lane).toBeVisible({ timeout: 10_000 })
  type Entry = { camera_id: string; sketch_keys?: Record<string, Record<string, { asset_id: string }>> }
  const drawn = async () => Object.keys(((await api<{ passes: Entry[] }>('GET', `/stages/${stage}`)).passes.find((e) => e.sketch_keys)?.sketch_keys ?? {}).sk1 ?? {}).sort()
  await lane.locator('.tl-label').click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Draw its keys for the clip' }).click()
  await expect.poll(drawn, { timeout: 30_000 }).toEqual(['0', '30'])
  // a draft with a Sketch keys node: the layer picked in the inspector, its keys read
  const v = (await api<{ versions: { id: string }[] }>('GET', `/story/shots/${shot}`)).versions[0]
  const gid = (await api<{ versions: { draft_graph_id: string }[] }>('POST', `/story/shots/${shot}/versions/${v.id}/draft`, { starter: 'empty' })).versions[0].draft_graph_id
  const g = await api<{ revision: number; nodes: unknown[] } & Record<string, unknown>>('GET', `/graphs/${gid}`)
  await api('PUT', `/graphs/${gid}`, { graph: { ...g, nodes: [{ id: 'sk', kind: 'sketch_keys', label: 'the moves', props: {} }] }, base: g.revision })
  await page.locator('button', { hasText: /^Draft$/ }).first().click()
  await page.locator('[data-testid="draft-stack"] .d-item[data-id="sk"]').click()
  await page.locator('[data-testid="sketch-layer-pick"] select').selectOption('sk1')
  type PlanNode = { id: string; keys?: { frame: number }[]; why?: string | null }
  const plan = async () => (await api<{ nodes: PlanNode[] }>('GET', `/graphs/${gid}/plan`)).nodes.find((n) => n.id === 'sk')
  await expect.poll(async () => (await plan())?.keys?.map((k) => k.frame), { timeout: 10_000 }).toEqual([0, 30])
  await expect(page.locator('[data-testid="draft-keys"] .d-key-row')).toHaveCount(2)
  await page.screenshot({ path: 'node_modules/.e2e/ky4b-sketch-keys.png' })
  // a stroke changed: the key at 30 is owed again, the node says how
  const d2 = await api<Record<string, unknown> & { sketch: { keys: { frame: number; strokes: unknown[] }[] }[] }>('GET', `/stages/${stage}`)
  d2.sketch[0].keys[1].strokes = [STROKE]
  await api('PUT', `/stages/${stage}`, d2)
  await expect.poll(async () => (await plan())?.why ?? '', { timeout: 10_000 }).toContain('Draw its keys for the clip')
})

test('make in one pass (KY5, D251): shots ticked on Episode\'s Finals, the sheet shows the split — each shot from its first key, a shot with neither key nor still left out and why — the inner keys at 0.6 by default (KQ14) or off, the words editable', async ({ page }) => {
  test.setTimeout(90_000)
  const tag = Date.now().toString(36)
  const e = env()
  const shots: string[] = []
  for (const [n, title] of ['One', 'Two', 'Three'].entries()) {
    const a = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `${title} ${tag}`, scene: 'new' })
    shots.push(a.shot_id)
    if (n === 2) continue                                                                          // no key, no still: left out
    const v = (await api<{ versions: { id: string; stage_id: string; camera_id: string | null; range: { start: number } | null }[] }>('GET', `/story/shots/${a.shot_id}`)).versions[0]
    const st = await api<{ revision: number; active_camera: string; range: { start: number } }>('GET', `/stages/${v.stage_id}`)
    const r0 = v.range?.start ?? st.range.start
    for (const f of n === 0 ? [r0, r0 + 30] : [r0]) {
      const png = plainPng(320 + n * 2 + (f % 5), 180), sha = createHash('sha256').update(png).digest('hex')
      const put = await fetch(`http://127.0.0.1:${e.port}/blobs/${sha}`, { method: 'PUT', headers: { 'X-Loom-Token': e.token, 'Content-Type': 'application/octet-stream' }, body: png })
      expect(put.ok).toBe(true)
      await api('POST', `/story/shots/${a.shot_id}/versions/${v.id}/keys`, { frame: f, camera_id: v.camera_id ?? st.active_camera, revision: st.revision,
        size: { w: 320, h: 180 }, passes: { clay: sha }, stamp: `s${f}` })
    }
  }
  await page.goto(`${appUrl()}#episode`)
  const finals = page.locator('[data-testid="episode-finals"]')
  for (const id of shots) await finals.locator(`li[data-id="${id}"] input.e-tick`).check()
  await expect(finals.locator('.e-finals-head')).toContainText('3 ticked')
  await finals.locator('button', { hasText: 'Make in one pass…' }).click()
  const sheet = page.locator('[data-testid="multishot-sheet"]')
  await expect(sheet.locator('[data-testid="multishot-passes"] > li')).toHaveCount(1)
  await expect(sheet.locator('.ms-pieces li')).toHaveCount(2)
  await expect(sheet.locator('.ms-pieces li').first()).toContainText('from its first key')
  await expect(sheet.locator('[data-testid="multishot-skipped"]')).toContainText('left out: no key on its first frame and no still')
  await expect(sheet.locator('.ms-pass-head')).toContainText('2 held')                            // shot 2's first key at its cut, shot 1's second at 0.6 (KQ14)
  const strength = sheet.locator('[data-field="inner_strength"] input')
  await strength.fill('0'); await strength.press('Enter')
  await expect(sheet.locator('.ms-pass-head')).toContainText('1 held')                            // only the first keys
  // D252: a key's own strength, set in the sheet — kept on the key, held even with the pass's inner keys off
  const pick = sheet.locator('.ms-key select').first()
  await pick.selectOption('0.2')
  await expect(sheet.locator('.ms-pass-head')).toContainText('2 held')
  type KeyLite = { frame: number; strength: number | null }
  await expect.poll(async () => (await api<{ versions: { keys: KeyLite[] }[] }>('GET', `/story/shots/${shots[0]}`)).versions[0].keys.map((k) => k.strength)).toEqual([null, 0.2])
  await expect(sheet.locator('.ms-key select').first()).toHaveValue('0.2')
  const words = sheet.locator('textarea.ms-words')
  await expect(words).toHaveValue(/Cut to shot 2, [a-z -]+shot/)                                         // D253: its framing named
  await words.fill('Two shots. Shot 1: she rises. Cut to shot 2: she turns.')
  await expect(sheet.locator('[data-testid="multishot-run"]')).toHaveText('Make ×1 ▶')
  await expect(sheet.locator('[data-testid="multishot-run"]')).toBeEnabled()
  await page.screenshot({ path: 'node_modules/.e2e/ky5-multishot.png' })
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await finals.locator(`li[data-id="${shots[0]}"]`).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Untick all' }).click()
  await expect(finals.locator('.e-finals-head')).not.toContainText('ticked')
})

test('a picture starts a shot (D259, D260; proto04_UI WD2): a Bin picture\'s For a shot ▸ makes a new shot with it as its still (from the Bin), Clay › Draft shows the starters as tiles, From a still starts the draft and Add a way puts a second one beside it', async ({ page }) => {
  test.setTimeout(90_000)
  const src = await freePicture()
  const [pic] = (await api<{ ids: string[] }>('POST', '/assets/duplicate', { ids: [src] })).ids
  await api('POST', '/groups/move', { items: [{ kind: 'asset', id: pic }], to: null })                          // on no page: Imports
  const before = new Set((await api<{ items: { id: string }[] }>('GET', '/story/shots')).items.map((s) => s.id))
  await openShell(page, 'bin')
  await openHome(page, 'imports')
  await page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${pic}"]`).click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'For a shot' }).hover()
  await page.locator('.ctx-menu .ctx-menu button.item', { hasText: /^A new shot from it/ }).click()
  const clay = page.locator('[data-testid="clay-layer"]')
  await expect(clay).toHaveAttribute('data-mode', 'draft')                                                       // the new shot, opened in Draft
  type V = { id: string; frame_asset_id: string | null; draft_graph_id: string | null; takes: { kind: string; id: string; source: string }[] }
  let made: { id: string; versions: V[] } | undefined
  await expect.poll(async () => { made = (await api<{ items: { id: string; versions: V[] }[] }>('GET', '/story/shots')).items.find((s) => !before.has(s.id)); return made?.versions[0].frame_asset_id }).toBe(pic)
  expect(made!.versions[0].takes.at(-1)).toMatchObject({ kind: 'image', id: pic, source: 'bin' })             // marked as brought from the Bin
  const tiles = page.locator('[data-testid="draft-none"]')
  await expect(tiles.locator('[data-starter]')).toHaveCount(9)                                            // D263: Speaking too
  await expect(tiles.locator('[data-starter="from_still"] .d-need.ok')).toContainText('a still')                 // its need met
  await expect(tiles.locator('[data-starter="from_keys"] .d-need.no')).toContainText('shot keys')              // not yet: says what it lacks
  await tiles.locator('[data-starter="from_still"] .d-starter-go').click()
  await expect(page.locator('[data-testid="draft-stack"]')).toBeVisible()
  const shot = await api<{ versions: V[] }>('GET', `/story/shots/${made!.id}`)
  const gid = shot.versions[0].draft_graph_id!
  const n0 = (await api<{ nodes: unknown[] }>('GET', `/graphs/${gid}`)).nodes.length
  await page.locator('[data-testid="draft-foot"] button[aria-label="＋ Add a way"]').click()
  await page.locator('.ctx-menu button.item', { hasText: /^From a still$/ }).click()
  await expect.poll(async () => (await api<{ nodes: unknown[] }>('GET', `/graphs/${gid}`)).nodes.length).toBe(2 * n0)   // beside it, the same draft
  expect((await api<{ versions: V[] }>('GET', `/story/shots/${made!.id}`)).versions[0].draft_graph_id).toBe(gid)
  await page.locator('nav.tabs button.tab', { hasText: 'Story' }).click()
  await expect(page.locator('[data-testid="shots-still"]')).toHaveAttribute('data-from', 'bin')                  // the ledger says where the still came from
})

test('Start (D262; proto04_UI UQ4): Project ▾ › Start… shows the ways into the project as tiles in their groups; A picture from words opens World › Sketches; Esc closes the sheet', async ({ page }) => {
  await openShell(page, 'bin')
  await expect(page.locator('[data-testid="start-sheet"]')).toHaveCount(0)                                   // the e2e project has pictures: not empty, Start stays shut
  await page.locator('button[aria-label="project menu"]').click()
  await page.locator('.menu.project-menu button', { hasText: /^Start…$/ }).click()
  const sheet = page.locator('[data-testid="start-sheet"]')
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('.start-group h4')).toHaveText(['Make', 'Bring in', 'Shots', 'Continue'])
  await expect(sheet.locator('.start-tile')).toHaveCount(10)
  await expect(sheet.locator('[data-tile="continue"]')).toContainText('Go on in Bin')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await page.locator('button[aria-label="project menu"]').click()
  await page.locator('.menu.project-menu button', { hasText: /^Start…$/ }).click()
  await sheet.locator('[data-tile="picture"]').click()
  await expect(sheet).toHaveCount(0)
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^World/)
  await expect(page.locator('[data-testid="world-sketches"]')).toBeVisible()
})

test('the Edit tab (D265; proto04_UI UQ7): a Bin picture\'s Open in Edit opens it in the Edit tab after the Bin — the editor there, Save beside it, Back to the Bin; World is left as it was', async ({ page }) => {
  await openShell(page, 'bin')
  await openHome(page, 'world/sketches', 'pictures')
  const tile = binTiles(page).first()
  await contextChoose(page, tile, 'Open in Edit')
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^Edit/)
  await expect(page.locator('[data-testid="edit-layer"] [data-testid="world-edit"]')).toBeVisible()
  await expect(page.locator('[data-testid="edit-layer"] .w-edit-foot button', { hasText: /^Save beside it/ })).toBeVisible()
  await page.locator('[data-testid="edit-layer"] .w-edit-foot button', { hasText: 'Back to the Bin' }).click()
  await expect(page.locator('nav.tabs button.tab.active')).toHaveText(/^Bin/)
  await page.locator('nav.tabs button.tab', { hasText: 'World' }).click()
  await expect(page.locator('[data-testid="world-edit"]')).toHaveCount(0)                                       // World is not in its Edit mode
})

test("the Layered final shot in Draft (D267, proto04_UI 06 F1): the Layered tile asks for the scene's layers, then the plate, each a click from the tile; the starter prepares the figure and gives it an Animate figure node still to make", async ({ page }) => {
  test.setTimeout(240_000)
  const made = await clayShot(page, 'Layered in Draft')
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  const img = await freePicture()
  const who = await api<{ id: string; name: string }>('POST', '/story/profiles', { name: `Lay ${Date.now().toString(36)}`, cls: 'character', hero_asset_id: img, appearance: 'a courier' })
  await api('PUT', `/story/profiles/${who.id}/versions/v1/anim-ref`, { side: 'front', asset_id: img })
  await libAdd(page, 'figures', who.name)
  await page.evaluate(() => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, 12))
  await page.locator('[data-testid="clay-shot-modes"] button[data-mode="draft"]').click()
  const tile = page.locator('[data-testid="draft-none"] [data-starter="layered"]')
  await expect(tile.locator('.d-starter-go')).toBeDisabled()
  await tile.locator('.d-need.no button', { hasText: 'make them' }).click()                               // the scene's layers: Clay renders them
  await page.locator('.modal.ask button.primary').click()
  await expect(tile.locator('.d-need.no button', { hasText: 'make it' })).toBeVisible({ timeout: 60_000 })   // then the plate
  await tile.locator('.d-need.no button', { hasText: 'make it' }).click()
  await expect(tile.locator('.d-starter-go')).toBeEnabled({ timeout: 60_000 })
  await tile.locator('.d-starter-go').click()
  await expect(page.locator('[data-testid="draft-stack"]')).toBeVisible({ timeout: 30_000 })
  const shot = await api<{ versions: { draft_graph_id: string | null }[] }>('GET', `/story/shots/${made.shot}`)
  type N = { id: string; kind: string; takes: unknown[]; props: Record<string, unknown> }
  const g = await api<{ nodes: N[] }>('GET', `/graphs/${shot.versions[0].draft_graph_id}`)
  const fig = g.nodes.find((n) => n.kind === 'animate_figure')!
  expect(fig.takes).toHaveLength(0)                                                                         // prepared, not performed: Render the stale performs it
  expect(String(fig.props.prompt)).toContain(who.name)                                                      // the run's words
  expect(g.nodes.some((n) => n.kind === 'over')).toBe(true)
  await expect(page.locator(`[data-testid="draft-stack"] .d-item[data-id="${fig.id}"]`)).toHaveAttribute('data-state', 'owed')
  // F2: the shot's final shot in Draft's Properties — the plate's method and settings, the figure's performance settings
  await page.locator('[data-testid="properties"] .props-tabs button[data-tab="final"]').click()
  const sec = page.locator('[data-testid="properties"] .final-section')
  await expect(sec.locator('li[data-kind="plate"] .plate-method')).toBeVisible()
  await expect(sec.locator('li[data-kind="plate"] [data-plate-settings]')).toBeVisible()
  await expect(sec.locator('li[data-kind="figure"] .perform-settings')).toBeVisible()
  // F4: the figure's window and head box by hand — the Windows view in place of Draft's viewer, from the node's right-click
  await page.locator(`.react-flow__node[data-id="${fig.id}"]`).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^Windows and head boxes$/ }).click()
  await expect(page.locator('[data-testid="draft-windows"]')).toBeVisible()
  await expect(page.locator('[data-testid="draft-windows"]')).not.toContainText('reading the final', { timeout: 30_000 })   // the final's boxes read
  await expect(page.locator('[data-testid="draft-windows"]')).not.toContainText('make the shot')
})

test('a shot with no scene in Clay (proto04_UI): the bench keeps its columns — the header on the left, the ways to a scene in the centre (a stray text node once pushed them into the corner)', async ({ page }) => {
  const s = await api<{ id: string }>('POST', '/story/shots', { name: `Sceneless ${Date.now().toString(36)}` })
  await openShell(page, 'clay')
  await page.goto(`${appUrl()}#clay/shot/${s.id}`)
  const ways = page.locator('[data-testid="clay-no-scene-ways"]')
  await expect(ways).toBeVisible()
  await expect(ways.locator('button', { hasText: 'An empty scene' })).toBeVisible()
  const left = await page.locator('[data-testid="clay-shot-header"]').boundingBox(), mid = await ways.boundingBox()
  expect(left!.y).toBeLessThan(200); expect(mid!.y).toBeLessThan(250)                                   // both at the top …
  expect(mid!.x).toBeGreaterThan(left!.x + left!.width - 1)                                             // … the ways to the right of the header
  await expect(page.locator('[data-testid="clay-no-scene"]')).not.toContainText('//')
})

test('Assemble (PW1, D272): the library on Clay\'s left adds blocks; Ctrl-click picks several, Align and Distribute move them by Properties\' Arrange settings; Repeat makes live copies by its fold; Snap\'s steps are settings', async ({ page }) => {
  test.setTimeout(120_000)
  await clayShot(page, `Assemble ${Date.now().toString(36)}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Obj = { id: string; kind: string; transform: { pos: number[]; rot: number[]; scale: number[] }; repeat: { count: number; step: number[] } | null }
  type Hook = { state: () => { current: { objects: Obj[] } }; setTransform: (id: string, t: Obj['transform']) => void; sampleAt: (f: number) => Promise<{ objects: Obj[] }> }
  const blocks = () => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current.objects.filter((o) => o.kind === 'prop'))
  for (let i = 0; i < 3; i++) await libAdd(page, 'blocks', 'block')
  await expect.poll(async () => (await blocks()).length).toBe(3)
  const ids = (await blocks()).map((b) => b.id)
  // spread them by hand first, so the tools have something to do
  await page.evaluate((ids) => { const s = (window as unknown as { __loom2Stage: Hook }).__loom2Stage
    ids.forEach((id, i) => s.setTransform(id, { pos: [i * 0.7 - 1, 0, -2 - i * 0.9], rot: [0, 0, 0], scale: [1, 1, 1] })) }, ids)
  // one picked, then two more with Ctrl in the scene list: Properties' Arrange fold
  const row = (id: string) => page.locator(`.outl-row[data-row="object"][data-id="${id}"]`)
  await row(ids[0]).click()
  await row(ids[1]).click({ modifiers: ['Control'] })
  await row(ids[2]).click({ modifiers: ['Control'] })
  await expect(row(ids[2])).toHaveAttribute('data-also', 'true')
  await expect(page.locator('[data-testid="assemble"] .arrange').getByRole('button', { name: 'Align' })).toBeEnabled()   // the row on the left follows the pick
  const fold = page.locator('[data-testid="arrange-fold"]')
  await expect(fold).toContainText('3 picked')
  await fold.locator('select[data-arr="axis"]').selectOption('2')                    // depth
  await fold.locator('select[data-arr="to"]').selectOption('active')
  await fold.getByRole('button', { name: 'Align' }).click()
  await expect.poll(async () => new Set((await blocks()).map((b) => b.transform.pos[2])).size).toBe(1)
  expect((await blocks()).find((b) => b.id === ids[0])!.transform.pos[2]).toBe(-2)  // the one picked first stays
  await fold.locator('select[data-arr="axis"]').selectOption('0')                    // across
  await fold.locator('select[data-arr="spread"]').selectOption('gap')
  await fold.locator('input[data-arr="gap"]').fill('1.5')
  await fold.getByRole('button', { name: 'Distribute' }).click()
  await expect.poll(async () => (await blocks()).map((b) => b.transform.pos[0]).sort((a, b) => a - b)).toEqual([-1, 0.5, 2])
  await page.screenshot({ path: 'node_modules/.e2e/pw1-arrange.png' })
  // Repeat on one: its fold, live copies in the scene as it is read
  await row(ids[0]).click()
  await expect(fold).toHaveCount(0)
  await page.locator('.sel-editor .verbs').getByRole('button', { name: 'Repeat' }).click()
  const rep = page.locator('[data-testid="repeat-fold"]')
  await expect(rep).toContainText('3 in all')
  await rep.locator('input[data-rep="count"]').fill('5')
  await expect(rep).toContainText('5 in all')
  await expect.poll(async () => (await blocks()).find((b) => b.id === ids[0])!.repeat?.count).toBe(5)
  const copies = await page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.sampleAt(0).then((d) => d.objects.filter((o) => o.id.includes('~r')).length))
  expect(copies).toBe(4)
  await page.screenshot({ path: 'node_modules/.e2e/pw1-repeat.png' })
  // saved with the scene (the server keeps the spec)
  await expect.poll(async () => (await api<{ items: { objects: { id: string; repeat: { count: number } | null }[] }[] }>('GET', '/stages')).items
    .some((s) => s.objects.some((o) => o.id === ids[0] && o.repeat?.count === 5)), { timeout: 10_000 }).toBe(true)
  // Snap's steps: Properties' Snap fold, kept
  const snap = page.locator('[data-testid="snap-fold"]')
  await snap.locator('summary').click()
  await snap.locator('input[data-snap="move"]').fill('0.5')
  await expect(snap.locator('summary')).toContainText('0.5 m')
})

test("Surfaces (PW2a, D273): a block's faces in Properties — a colour on all of them, a Bin picture tiled on its top by the Bin's pick, its tile size; a place's set face's colour in World's Set; kept on the server", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  await clayShot(page, `Surfaces ${tag}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Surf = { kind: string; colour: string; asset_id: string | null; tile_m: number[] }
  type Obj = { id: string; kind: string; name: string; surfaces: Record<string, Surf> }
  const block = () => page.evaluate(() => (window as unknown as { __loom2Stage: { state: () => { current: { objects: Obj[] } } } }).__loom2Stage.state().current.objects.find((o) => o.kind === 'prop'))
  await libAdd(page, 'blocks', 'block')
  await expect.poll(async () => !!(await block())).toBe(true)
  const b = (await block())!
  await page.evaluate((id) => (window as unknown as { __loom2Stage: { select: (id: string) => void } }).__loom2Stage.select(id), b.id)   // picked (a new block is already)
  const fold = page.locator('[data-testid="block-surfaces"]')
  await expect(fold.locator('summary').first()).toContainText('clay')
  await fold.locator('summary').first().click()
  const all = fold.locator('[data-testid="surface-all"]')
  await all.locator('select[data-surf="kind"]').selectOption('colour')
  await all.locator('input[data-surf="colour"]').fill('#336699')
  await expect.poll(async () => (await block())!.surfaces.all?.colour).toBe('#336699')
  // the top: a picture from the Bin, by its pick
  const top = fold.locator('details.surface-face[data-face="top"]')
  await top.locator('summary').click()
  await top.locator('select[data-surf="kind"]').selectOption('picture')                                    // no picture yet: the Bin's pick starts
  const bin = page.locator('.dock .bin')
  await expect(bin).toBeVisible()
  await drawerHome(page, 'world/sketches')
  await bin.locator('.bin-bar .segmented button', { hasText: 'pictures' }).click(); await drawerListed(page)
  await expect(bin.locator('.bin-bar .picking')).toContainText(`picking for: ${b.name} · top`)
  await bin.locator('.bin-grid .w-tile').first().locator(`.b-corner[aria-label="${b.name} · top"]`).click()
  await expect.poll(async () => (await block())!.surfaces.top?.kind).toBe('picture')
  await top.locator('input[data-surf="tile-w"]').fill('0.5')
  await expect.poll(async () => (await block())!.surfaces.top?.tile_m[0]).toBe(0.5)
  await expect(fold.locator('summary').first()).toContainText('2 set')
  await page.screenshot({ path: 'node_modules/.e2e/pw2a-block.png' })
  await expect.poll(async () => (await api<{ items: { objects: Obj[] }[] }>('GET', '/stages')).items
    .some((s) => s.objects.some((o) => o.id === b.id && o.surfaces.top?.tile_m[0] === 0.5 && !!o.surfaces.top?.asset_id)), { timeout: 10_000 }).toBe(true)
  // PW2b: a picture cast from the camera onto every face, baked in the browser (no GPU job), each face a Bin picture of lineage surface-bake
  const proj = page.locator('[data-testid="project-fold"]')
  await proj.locator('summary').click()
  await proj.locator('select[data-proj="reach"]').selectOption('all')
  await proj.locator('input[data-proj="texel"]').fill('0.02')
  await proj.getByRole('button', { name: 'Cast a picture onto it…' }).click()
  await expect(bin.locator('.bin-bar .picking')).toContainText(`picking for: Cast onto ${b.name}`)
  await bin.locator('.bin-grid .w-tile').nth(2).locator(`.b-corner[aria-label="Cast onto ${b.name}"]`).click()
  type Cast = Surf & { source_asset_id: string | null; camera: { pos: number[] } | null; texel_m: number | null }
  await expect.poll(async () => Object.values((await block())!.surfaces as Record<string, Cast>).filter((s) => s.kind === 'projected').length, { timeout: 30_000 }).toBe(6)
  const front = (await block())!.surfaces.front as Cast
  expect(!!front.source_asset_id && !!front.camera && front.texel_m).toBeTruthy()
  const baked = await api<{ lineage_kind: string; params: { face: string; object_id: string } }>('GET', `/assets/${front.asset_id}`)
  expect([baked.lineage_kind, baked.params.face, baked.params.object_id]).toEqual(['surface-bake', 'front', b.id])
  await expect(fold.locator('details.surface-face[data-face="front"] summary')).toContainText('cast from a camera')
  await page.screenshot({ path: 'node_modules/.e2e/pw2b-cast.png' })
  const pics = await fold.locator('.surface-pic img').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right))
  expect(pics.length > 0 && pics.every((r) => r <= 1600)).toBe(true)                                         // the pictures stay inside the panel
  // PW2a: a picture dragged from the Bin onto a face asks which — that face, all of them, or an image plane as before
  await page.locator('[data-testid="assemble"] .arrange').getByRole('button', { name: 'Frame the selection' }).click()
  const tile = (await bin.locator('.bin-grid .w-tile').nth(4).boundingBox())!, cv = (await page.locator('canvas.stage-canvas').boundingBox())!
  await page.mouse.move(tile.x + 40, tile.y + 40); await page.mouse.down(); await page.mouse.move(tile.x + 60, tile.y + 20, { steps: 4 })
  await page.mouse.move(cv.x + cv.width / 2, cv.y + cv.height / 2, { steps: 12 }); await page.mouse.up()
  const drop = page.locator('.ctx-menu')
  await expect(drop).toContainText('An image plane here')
  await drop.locator('button', { hasText: 'Tile it on all its faces' }).click()
  await expect.poll(async () => (await block())!.surfaces.all?.kind).toBe('picture')
  // a place's set: a face's colour in World's Set (every face listed, baked or not)
  type ProfileLite = { id: string; versions: { id: string; place_set: { faces: { baked_asset_id: string | null }[]; surfaces: Record<string, Surf> } | null }[] }
  const place = await api<ProfileLite>('POST', '/story/profiles', { name: `Surface room ${tag}`, cls: 'place', appearance: 'a small bookshop' })
  const ps = async () => (await api<ProfileLite>('GET', `/story/profiles/${place.id}`)).versions[0].place_set
  await openLibrary(page, 'place', place.id)
  const sec = page.locator('section.place-set')
  await sec.locator('.set-starter button', { hasText: /^A room/ }).click()
  await expect.poll(async () => (await ps())?.faces.filter((f) => f.baked_asset_id).length ?? 0, { timeout: 30_000 }).toBeGreaterThan(0)
  const list = sec.locator('[data-testid="set-surfaces"]')
  await list.locator('summary').first().click()
  const face = list.locator('details.surface-face').first()
  const fid = await face.getAttribute('data-face')
  await face.locator('summary').click()
  await face.locator('select[data-surf="kind"]').selectOption('colour')
  await face.locator('input[data-surf="colour"]').fill('#aa8855')
  await expect.poll(async () => (await ps())?.surfaces?.[fid!]?.colour, { timeout: 10_000 }).toBe('#aa8855')
  await page.screenshot({ path: 'node_modules/.e2e/pw2a-set.png' })
})

test("Paint a face from words (PW2c, D273): the words by face and every setting in Properties' Paint; a job a face, the scene editable meanwhile; each lands on its face with no reload, an edit made during it kept; a stopped one lets its face go", async ({ page }) => {
  test.setTimeout(150_000)
  await clayShot(page, `Paint ${Date.now().toString(36)}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Surf = { kind: string; asset_id: string | null; words: string; paint_job_id: string | null }
  type Obj = { id: string; kind: string; name: string; transform: { pos: number[] }; surfaces: Record<string, Surf>; paint: { sentence_level: string; expand: number; seed: number } | null }
  type Hook = { state: () => { current: { objects: Obj[] } }; select: (id: string) => void }
  const block = () => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current.objects.find((o) => o.kind === 'prop'))
  await libAdd(page, 'blocks', 'block')
  await expect.poll(async () => !!(await block())).toBe(true)
  const b = (await block())!
  await page.evaluate((id) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.select(id), b.id)
  const fold = page.locator('[data-testid="paint-fold"]')
  await fold.locator('summary').first().click()
  const go = fold.locator('.run-foot button')
  await expect(go).toBeDisabled()                                                                            // nothing named: nothing to paint
  await fold.locator('.paint-face[data-face="top"] input').fill('worn oak slats'); await page.keyboard.press('Enter')
  await fold.locator('.paint-face[data-face="front"] input').fill('black iron'); await page.keyboard.press('Enter')
  // the settings: the sentence in full, a further setting behind more
  await fold.locator('[data-word="sentence_level"] textarea').fill('{what}, seen from above'); await fold.locator('summary').first().focus()
  await fold.locator('[data-testid="run-more"]').click()
  await fold.locator('[data-field="expand"] input').fill('3'); await page.keyboard.press('Enter')
  await fold.locator('[data-field="seed"] input').fill('7'); await page.keyboard.press('Enter')
  await expect.poll(async () => { const p = (await block())!.paint; return p && [p.sentence_level, p.expand, p.seed] }).toEqual(['{what}, seen from above', 3, 7])
  await page.screenshot({ path: 'node_modules/.e2e/pw2c-form.png' })
  await expect(go).toHaveText('Paint 2 faces ▶')
  await go.click()
  await expect.poll(async () => Object.values((await block())!.surfaces).filter((s) => s.paint_job_id || s.asset_id).length).toBe(2)
  await page.locator('.sel-editor .kv', { hasText: /^position/ }).locator('input').first().fill('0.75'); await page.keyboard.press('Enter')   // the scene edited while they are painted
  await expect.poll(async () => { const s = (await block())!.surfaces; return [s.top, s.front].map((x) => `${x?.kind}:${!!x?.asset_id}:${x?.paint_job_id ?? ''}:${x?.words}`) }, { timeout: 60_000 })
    .toEqual(['painted:true::worn oak slats', 'painted:true::black iron'])
  expect((await block())!.transform.pos[0]).toBe(0.75)                                                         // the edit stands, no reload
  const top = (await block())!.surfaces.top
  const a = await api<{ lineage_kind: string; job_id: string; params: { words: string; face: string } }>('GET', `/assets/${top.asset_id}`)
  expect([a.lineage_kind, a.params.face, a.params.words]).toEqual(['surface-paint', 'top', 'worn oak slats'])
  const job = (await api<{ items: { id: string; recipe: { prompt_text: string; expand: number; mode: string } }[] }>('GET', '/jobs')).items.find((j) => j.id === a.job_id)!
  expect([job.recipe.mode, job.recipe.prompt_text, job.recipe.expand]).toEqual(['fill', 'worn oak slats, seen from above', 3])
  await expect(page.locator('[data-testid="block-surfaces"] details[data-face="top"] summary')).toContainText('painted: worn oak slats')
  await expect.poll(async () => (await api<{ items: { objects: Obj[] }[] }>('GET', '/stages')).items.some((s) => s.objects.some((o) => o.id === b.id && o.transform.pos[0] === 0.75 && o.surfaces.top?.asset_id === top.asset_id)), { timeout: 10_000 }).toBe(true)
  await page.screenshot({ path: 'node_modules/.e2e/pw2c-painted.png' })
  // undo steps back past the paint and redo brings the picture, not the marker of a job long over
  await fold.locator('.paint-face[data-face="top"] input').fill('red paint'); await page.keyboard.press('Enter')
  await fold.locator('.paint-face[data-face="top"] button').click()
  await expect.poll(async () => { const s = (await block())!.surfaces.top; return `${s.words}:${s.paint_job_id ?? ''}` }, { timeout: 60_000 }).toBe('red paint:')
  await page.locator('.gizmo-bar').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await block())!.surfaces.top.words).toBe('worn oak slats')
})

test("a place of several pieces (PW3, D275): things picked in Clay made a World place that stands in their stead; one more added to it; taken apart, moved and put back, another scene following; World's Set lists them, their fields the place's", async ({ page }) => {
  test.setTimeout(180_000)
  const tag = Date.now().toString(36)
  await clayShot(page, `Pieces ${tag}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Obj = { id: string; kind: string; name: string; profile_id: string | null; transform: { pos: number[]; rot: number[]; scale: number[] }; pieces: Obj[]; pieces_out: boolean; piece_of: string | null }
  type Hook = { state: () => { current: { objects: Obj[] } }; select: (id: string | null) => void; setTransform: (id: string, t: Obj['transform']) => void; sampleAt: (f: number) => Promise<{ objects: Obj[] }> }
  const objs = () => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current.objects)
  const move = (id: string, pos: number[]) => page.evaluate(([i, p]) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.setTransform(i as string, { pos: p as number[], rot: [0, 0, 0], scale: [1, 1, 1] }), [id, pos] as const)
  const row = (id: string) => page.locator(`.outl-row[data-row="object"][data-id="${id}"]`)
  const arrange = page.locator('[data-testid="assemble"] .arrange')
  for (let i = 0; i < 2; i++) await libAdd(page, 'blocks', 'block')
  await expect.poll(async () => (await objs()).length).toBe(2)
  const [a, b] = (await objs()).map((o) => o.id)
  await move(a, [1, 0, -4]); await move(b, [5, 0, -4])
  await page.evaluate((i) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.select(i), a)
  await row(b).click({ modifiers: ['Control'] })
  await arrange.getByRole('button', { name: 'Make a place of them…' }).click()
  await page.locator('.modal.ask input').fill(`Yard ${tag}`); await page.locator('.modal.ask button.primary').click()
  await expect.poll(async () => (await objs()).map((o) => `${o.kind}:${o.pieces.length}`)).toEqual(['set:2'])           // one thing in their stead
  const set = (await objs())[0]
  expect([set.transform.pos, set.pieces.map((p) => p.transform.pos[0])]).toEqual([[3, 0, -4], [-2, 2]])                // in the middle of them, on the floor
  type ProfileLite = { id: string; name: string; versions: { pieces: Obj[] }[] }
  const pieces = async () => (await api<ProfileLite>('GET', `/story/profiles/${set.profile_id}`)).versions[0].pieces
  expect((await pieces()).length).toBe(2)
  const shown = () => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.sampleAt(0).then((d) => d.objects.filter((o) => o.id.includes('~p')).map((o) => o.transform.pos)))
  expect(await shown()).toEqual([[1, 0, -4], [5, 0, -4]])                                                                 // where they stood
  // one more thing added to it
  await libAdd(page, 'blocks', 'block')
  await expect.poll(async () => (await objs()).length).toBe(2)
  await row((await objs())[1].id).click({ modifiers: ['Control'] }).catch(() => undefined)
  await page.evaluate((i) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.select(i), set.id)
  await row((await objs())[1].id).click({ modifiers: ['Control'] })
  await arrange.getByRole('button', { name: 'Add them to the place' }).click()
  await expect.poll(async () => (await objs()).map((o) => `${o.kind}:${o.pieces.length}`)).toEqual(['set:3'])
  // taken apart, one moved, put back
  const fold = page.locator('[data-testid="pieces-fold"]')
  await expect(fold).toContainText('Pieces · 3')
  await page.screenshot({ path: 'node_modules/.e2e/pw3-place.png' })
  await fold.getByRole('button', { name: 'Take its pieces apart' }).click()
  await expect.poll(async () => (await objs()).filter((o) => o.piece_of === set.id).length).toBe(3)
  expect(await shown()).toEqual([])
  const first = (await objs()).find((o) => o.piece_of === set.id)!
  await move(first.id, [1, 2, -4])
  await expect(fold).toContainText('apart here')
  await fold.getByRole('button', { name: 'Put its pieces back' }).click()
  await expect.poll(async () => (await objs()).map((o) => `${o.kind}:${o.pieces.length}:${o.pieces_out}`)).toEqual(['set:3:false'])
  expect((await pieces())[0].transform.pos).toEqual([-2, 2, 0])
  // World's Set: the place drawn, its pieces listed, a field moved — and the scene follows
  await openLibrary(page, 'place', set.profile_id!)
  await expect(page.locator('[data-testid="stage-look"] canvas')).toBeVisible()
  const list = page.locator('[data-testid="place-pieces"]')
  await expect(list.locator('.piece-row')).toHaveCount(3)
  await expect(list.locator('.piece-row > summary').nth(2)).toContainText('Prop 3')                                         // named apart
  await expect(page.locator('body')).not.toContainText('1 to go')                                                          // pieces alone need no set picture
  await list.locator('.piece-row').first().locator('summary').first().click()
  await list.locator('.piece-row').first().getByLabel(/place m y$/).fill('1'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await pieces())[0].transform.pos).toEqual([-2, 1, 0])
  await page.screenshot({ path: 'node_modules/.e2e/pw3-world.png' })
  const other = await api<{ shot_id: string }>('POST', '/story/flow/shots', { title: `Elsewhere ${tag}`, scene: 'new', place_id: set.profile_id })
  const sid = (await api<{ versions: { stage_id: string }[] }>('GET', `/story/shots/${other.shot_id}`)).versions[0].stage_id
  expect((await api<{ objects: Obj[] }>('GET', `/stages/${sid}`)).objects[0].pieces[0].transform.pos).toEqual([-2, 1, 0])
  // opened there it is drawn, free and through the camera (whose view drew the bare document: no copies, no pieces)
  await page.goto(`${appUrl()}#clay/shot/${other.shot_id}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  const drawn = () => page.evaluate(() => (window as unknown as { __loom2Stage: { drawn: () => string[] } }).__loom2Stage.drawn().filter((i) => i.includes('~p')).length)
  await expect.poll(drawn).toBe(3)
  await page.keyboard.press('0')
  await page.waitForTimeout(300)
  expect(await drawn()).toBe(3)
})

test("ground, paths, a sky and things scattered (PW4, D276): a ground shaped by its settings, a path drawn on it with the mouse and lying on it, blocks scattered on its shape, its heights taken from what stands there; a sky with a picture and a haze; no GPU job", async ({ page }) => {
  test.setTimeout(150_000)
  const { shot, stage } = await clayShot(page, `Land ${Date.now().toString(36)}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Obj = { id: string; kind: string; name: string; transform: { pos: number[]; scale: number[] }; ground: { shape: string; strength: number; n: number; paths: { points: number[][]; width: number; surface: { colour: string } }[] } | null
    sky: { kind: string; asset_id: string | null; haze: boolean } | null; scatter: { what: string; count: number; things: { name: string }[] } | null }
  type Hook = { state: () => { current: { objects: Obj[] } }; select: (id: string | null) => void; setTransform: (id: string, t: object) => void; sampleAt: (f: number) => Promise<{ objects: Obj[] }>; drawn: () => string[] }
  const objs = () => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current.objects)
  const pick = (id: string) => page.evaluate((i) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.select(i), id)
  await libAction(page, 'land', 'Add ground')
  const ground = async () => (await objs()).find((o) => o.ground)!
  await expect.poll(async () => (await objs()).filter((o) => o.ground).length).toBe(1)
  const id = (await ground()).id, fold = page.locator('[data-testid="ground-fold"]')
  await fold.locator('select[data-land="shape"]').selectOption('dunes')
  await fold.locator('input[data-land="strength"]').fill('3'); await page.keyboard.press('Enter')
  await expect.poll(async () => { const g = (await ground()).ground!; return `${g.shape} ${g.strength}` }).toBe('dunes 3')
  // a path: Draw a path, then clicks on the ground
  await page.locator('[data-testid="paths-fold"]').getByRole('button', { name: 'Draw a path' }).click()
  const cv = (await page.locator('canvas.stage-canvas').boundingBox())!
  for (const [x, y] of [[0.35, 0.75], [0.5, 0.62], [0.62, 0.55]]) { await page.mouse.click(cv.x + cv.width * x, cv.y + cv.height * y); await page.waitForTimeout(250) }
  await expect.poll(async () => (await ground()).ground!.paths[0]?.points.length).toBe(3)
  const row = page.locator('[data-testid="paths-fold"] .piece-row')
  await row.locator('input[data-land="width"]').fill('2.5'); await page.keyboard.press('Enter')
  await row.locator('input[data-surf="colour"]').fill('#d8c08a')
  await expect.poll(async () => { const p = (await ground()).ground!.paths[0]; return `${p.width} ${p.surface.colour}` }).toBe('2.5 #d8c08a')
  await row.getByRole('button', { name: 'Done drawing' }).click()
  // things scattered: a block picked becomes what a scatter lays, standing on the dunes
  await libAdd(page, 'blocks', 'block')
  await expect.poll(async () => (await objs()).some((o) => o.kind === 'prop' && !o.ground)).toBe(true)
  await pick((await objs()).find((o) => o.kind === 'prop' && !o.ground)!.id)
  await page.locator('[data-testid="assemble"] .arrange').getByRole('button', { name: 'Scatter them' }).click()
  await expect.poll(async () => (await objs()).filter((o) => o.scatter).map((o) => `${o.scatter!.what} ${o.scatter!.things.length}`)).toEqual(['things 1'])
  await page.locator('[data-testid="scatter-fields"] input[aria-label="count"]').fill('30')
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.drawn().filter((i) => i.includes('~t')).length)).toBe(30)
  const ys = await page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.sampleAt(0).then((d) => d.objects.filter((o) => o.id.includes('~t')).map((o) => o.transform.pos[1])))
  expect(new Set(ys.map((y) => y.toFixed(2))).size).toBeGreaterThan(5)                                                     // each at its own height
  // a sky: a wide picture from the Bin, a haze
  await libAction(page, 'land', 'Add sky')
  const sky = page.locator('[data-testid="sky-fold"]')
  await sky.locator('select[data-land="kind"]').selectOption('band')
  await drawerHome(page, 'world/sketches')
  await page.locator('.dock .bin .bin-grid .w-tile .b-corner').first().click()                       // the first that can be a sky: the newest may be clips
  await sky.locator('input[data-land="haze"]').check()
  await expect.poll(async () => { const s = (await objs()).find((o) => o.sky)!.sky!; return `${s.kind} ${!!s.asset_id} ${s.haze}` }).toBe('band true true')
  await page.screenshot({ path: 'node_modules/.e2e/pw4-land.png' })
  // the ground laid over what stands on its place
  await libAdd(page, 'blocks', 'block')
  const b = (await objs()).filter((o) => o.kind === 'prop' && !o.ground).pop()!
  await page.evaluate((i) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.setTransform(i, { pos: [5, 0, 5], rot: [0, 0, 0], scale: [12, 4, 12] }), b.id)
  await pick((await objs()).find((o) => o.scatter)!.id); await page.keyboard.press('Delete')
  await pick(id)
  await page.waitForTimeout(300)
  await fold.getByRole('button', { name: 'Shape from over what stands here' }).click()
  await expect.poll(async () => { const g = await ground(); return [g.ground!.shape, g.ground!.n] }).toEqual(['heights', 97])
  const taken = (await ground()).ground as unknown as { heights: number[]; strength: number }, at = (x: number, z: number) => taken.heights[Math.round((z / 40 + 0.5) * 96) * 97 + Math.round((x / 40 + 0.5) * 96)]
  expect([taken.strength, at(5, 5), at(9, 1), at(-5, 5), at(5, -5), at(-15, -15)]).toEqual([4, 1, 1, 0, 0, 0])              // the block where it stands, not mirrored; the floor elsewhere
  await expect.poll(async () => (await api<{ items: { objects: Obj[] }[] }>('GET', '/stages')).items.some((s) => s.objects.some((o) => o.id === id && o.ground?.n === 97 && o.ground.paths.length === 1)), { timeout: 10_000 }).toBe(true)
  expect(await jobsNaming(shot, stage)).toBe(0)                                                            // no job of this shot's or its scene's
})

test("a prop's four sides (D282): each side's picture from the Bin, a turn of its neighbour or Make's framing, cut out and framed alike as a job of its own, and the model built from them in Model when asked", async ({ page }) => {
  test.setTimeout(180_000)
  type Pic = { asset_id: string; from_asset_id: string | null }
  type Ver = { sides: (Record<string, Pic | null> & { framing: { pad: number } }) | null; model_asset_id: string | null; model_sides: Record<string, string>; mesh: { model_id: string | null } | null }
  type Job = { status: string; origin: { ref: string | null } | null; recipe: { kind: string; move?: string; model_id?: string; asset_id?: string; sides?: Record<string, string>; pad?: number; width?: number; height?: number; prompt_text?: string } }
  const pics = { front: await freePicture('front'), left: await freePicture('left'), right: await freePicture('right') }
  const name = `Kiosk ${Date.now().toString(36)}`
  const prop = await api<{ id: string }>('POST', '/story/profiles', { name, cls: 'prop', appearance: 'a green newspaper kiosk' })
  const ver = async () => (await api<{ versions: Ver[] }>('GET', `/story/profiles/${prop.id}`)).versions[0]
  const mine = async () => (await api<{ items: Job[] }>('GET', '/jobs')).items.filter((j) => j.origin?.ref === prop.id)
  await openShell(page, `world/prop/${prop.id}/v1/clay/sides`)
  await expect(page.locator('[data-testid="world-clay-tabs"] button.active')).toHaveText('Four sides')
  const form = page.locator('[data-testid="prop-sides"]'), slot = (id: string) => page.locator(`[data-testid="sides-centre"] .side-slot[data-side="${id}"]`)
  const frame = form.getByRole('button', { name: /Cut out and frame/ })
  await expect(page.locator('[data-testid="sides-centre"] .side-slot')).toHaveCount(4)
  await expect(frame).toBeDisabled()
  await expect(slot('back').getByRole('button', { name: /Turn the left/ })).toBeDisabled()                              // no left yet
  // from the Bin: the drawer's pick lands on the side it was started for
  const bin = page.locator('.dock .bin')
  await slot('front').getByRole('button', { name: /From the Bin/ }).click()
  await expect(bin).toBeVisible()
  await drawerHome(page, 'imports')
  await expect(bin.locator('.bin-bar .picking')).toContainText(`picking for: ${name}: the front`)
  await bin.locator(`.bin-grid .w-tile[data-id="${pics.front}"]`).locator(`.b-corner[aria-label="${name}: the front"]`).click()
  await expect.poll(async () => (await ver()).sides?.front?.asset_id).toBe(pics.front)
  await expect(slot('front').locator('img')).toBeVisible()
  for (const k of ['left', 'right'] as const) await api('PUT', `/story/profiles/${prop.id}/versions/v1/sides`, { [k]: pics[k] })
  await expect(slot('right').locator('img')).toBeVisible()
  // a quarter turn of its neighbour: New angle's own sheet, its picture a candidate until it is taken
  await slot('back').getByRole('button', { name: /Turn the left/ }).click()
  const sheet = page.locator('.modal.angle-sheet')
  await expect(sheet.locator('.angle-tab .ref-slot.source img')).toBeVisible()
  expect((await mine()).length).toBe(0)
  await sheet.locator('.foot button.primary', { hasText: /^New angle/ }).click()
  const back = page.locator('[data-testid="sides-pictures"] .anim-ref-cand[data-side="side_back"]').first()
  await expect(back).toBeVisible({ timeout: 45_000 })
  expect((await mine()).map((j) => `${j.recipe.kind} ${j.recipe.move} ${j.recipe.asset_id === pics.left}`)).toEqual(['reangle right90 true'])
  expect((await ver()).sides?.back ?? null).toBeNull()                                                                    // made, not taken
  const turned = (await back.getAttribute('data-id'))!
  await back.getByRole('button', { name: 'Use as the back' }).click()
  await expect.poll(async () => (await ver()).sides?.back?.asset_id).toBe(turned)
  // framed alike: the setting typed is what runs, each picture from the one it first was
  await form.locator('.run-row[data-field="pad"] input').first().fill('1.3'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await ver()).sides?.framing.pad).toBe(1.3)
  await page.screenshot({ path: 'node_modules/.e2e/d282-sides.png' })
  await frame.click()
  await expect.poll(async () => Object.values((await ver()).sides ?? {}).filter((x) => (x as Pic | null)?.from_asset_id).length, { timeout: 45_000 }).toBe(4)
  const first = (await ver()).sides!
  expect(['front', 'left', 'back', 'right'].map((k) => first[k]!.from_asset_id)).toEqual([pics.front, pics.left, turned, pics.right])
  const square = await api<{ w: number; h: number; lineage_kind: string }>('GET', `/assets/${first.front!.asset_id}`)
  expect([square.w, square.h, square.lineage_kind]).toEqual([1024, 1024, 'prop-side'])
  await expect(frame).toBeEnabled()
  await frame.click()                                                                                                     // again: never a framed one framed
  await expect.poll(async () => (await mine()).filter((j) => j.recipe.kind === 'frame_sides' && j.status === 'done').length, { timeout: 45_000 }).toBe(2)
  for (const j of (await mine()).filter((x) => x.recipe.kind === 'frame_sides')) expect([j.recipe.pad, j.recipe.sides!.front, j.recipe.sides!.back]).toEqual([1.3, pics.front, turned])
  await expect(slot('front')).toHaveAttribute('data-framed', 'yes')
  await page.screenshot({ path: 'node_modules/.e2e/d282-framed.png' })
  // Make on a side's framing: square, its own words, nothing queued by it
  const n = (await mine()).length
  await slot('left').getByRole('button', { name: /Frame it in Make/ }).click()
  const makeCol = page.locator('[data-testid="world-make"]')
  await expect(makeCol.locator('.w-framing button.active')).toHaveText('left side')
  await page.screenshot({ path: 'node_modules/.e2e/d282-make.png' })
  expect((await mine()).length).toBe(n)
  await page.evaluate((id) => { location.hash = `#world/prop/${id}/v1/clay/sides` }, prop.id)
  // the model: under open no model reads sides, and the screen says so
  if (JSON.parse(process.env.LOOM2_E2E ?? '{}').variant === 'open') { await expect(form).toContainText("No model in this build reads an object's sides"); return }
  await form.getByRole('button', { name: /To Model, from these/ }).click()
  await expect(page.locator('[data-testid="world-clay-tabs"] button.active')).toHaveText('Model')
  const model = page.locator('[data-testid="world-clay-builder"] .prop-model'), mform = model.locator('[data-testid="model-run-form"]')
  await expect(mform.locator('.model-card')).toHaveCount(2)
  await expect(mform).toContainText(/≈ \d+ min from 4 sides/)
  expect((await mine()).length).toBe(n)                                                                                   // picked, not started
  await page.screenshot({ path: 'node_modules/.e2e/d282-model.png' })
  await model.getByRole('button', { name: 'Make the 3D model' }).click()
  await page.locator('.modal.ask button.primary').click()
  await expect.poll(async () => (await ver()).model_asset_id, { timeout: 90_000 }).not.toBeNull()
  const built = await ver(), now = Object.fromEntries(['front', 'left', 'back', 'right'].map((k) => [k, built.sides![k]!.asset_id]))
  expect(built.model_sides).toEqual(now)
  const run = (await mine()).find((j) => j.recipe.kind === 'image_to_mesh')!
  expect([run.recipe.asset_id, run.recipe.sides]).toEqual([now.front, { left: now.left, back: now.back, right: now.right }])
  await expect(model.locator('[data-status]')).toContainText('built from 4 sides')
  // another picture for a side: the model says what it was made from
  await api('PUT', `/story/profiles/${prop.id}/versions/v1/sides`, { right: null })
  await expect(model.locator('[data-status]')).toContainText('made from other side pictures')
})

test("a place's sky (D281): painted all round from its own words, a wide one made in Make by its framing and taken, each put on the place by its button and its values changed; the scene that shows the place follows", async ({ page }) => {
  test.setTimeout(150_000)
  type Sky = { kind: string; asset_id: string | null; horizon: number; brightness: number }
  type Ver = { pano: { sky_asset_id: string | null; picture_asset_id: string | null } | null; pieces: { id: string; preset: string; sky: Sky | null; transform: { rot: number[] } }[] }
  const place = await api<{ id: string }>('POST', '/story/profiles', { name: `Moor ${Date.now().toString(36)}`, cls: 'place', appearance: 'a stone cottage on a moor' })
  const ver = async () => (await api<{ versions: Ver[] }>('GET', `/story/profiles/${place.id}`)).versions[0]
  const sky = async () => (await ver()).pieces.find((x) => x.sky)?.sky ?? null
  const mine = async () => (await api<{ items: { origin: { ref: string | null; surface: string; payload: { side?: string; step?: string } | null } | null; recipe: { kind: string; prompt_text?: string; width?: number; height?: number; mentions?: unknown[] } }[] }>('GET', '/jobs')).items.filter((j) => j.origin?.ref === place.id)
  await openShell(page, `world/place/${place.id}/v1/clay/sky`)
  const form = page.locator('[data-testid="place-sky"]'), fold = (id: string) => page.locator(`[data-testid="round-${id}"]`)
  await expect(page.locator('[data-testid="world-clay-tabs"] button.active')).toHaveText('Sky')
  await expect(form.getByRole('button', { name: 'As a dome' })).toBeDisabled()
  // all round: its own words, never the place's
  const make = fold('sky').getByRole('button', { name: 'Make the sky' })
  await expect(make).toBeDisabled()
  await fold('sky').locator('.round-words[data-word="prompt_text"] textarea').fill('storm clouds at dusk'); await page.keyboard.press('Tab')
  await expect(make).toBeEnabled()
  await make.click()
  await expect.poll(async () => !!(await ver()).pano?.sky_asset_id, { timeout: 30_000 }).toBe(true)
  const dome = (await ver()).pano!.sky_asset_id
  expect([(await ver()).pano!.picture_asset_id, (await ver()).pieces.length]).toEqual([null, 0])                             // not the place's picture, nor on it yet
  expect((await mine()).map((j) => `${j.recipe.kind} ${j.origin!.payload!.step} ${j.recipe.prompt_text}`)).toEqual(['panorama sky storm clouds at dusk'])
  await form.getByRole('button', { name: 'As a dome' }).click()
  await expect.poll(async () => { const s = await sky(); return `${s?.kind} ${s?.asset_id}` }).toBe(`dome ${dome}`)
  await expect(form.getByRole('button', { name: 'As a dome' })).toHaveClass(/active/); await expect(form.getByRole('button', { name: 'As a wide band' })).not.toHaveClass(/active/)
  await expect(page.locator('[data-testid="sky-centre"] [data-testid="stage-look"] canvas')).toBeVisible({ timeout: 20_000 })
  await form.locator('input[data-land="turn"]').fill('40'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await ver()).pieces.find((x) => x.sky)?.transform.rot[1]).toBe(40)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/d281-dome.png' })
  // a wide one: Make on its framing, nothing queued by that; its words the sky's alone
  await form.getByRole('button', { name: /A wide sky in Make/ }).click()
  const makeCol = page.locator('[data-testid="world-make"]')
  await expect(makeCol.locator('.w-framing button.active')).toHaveText('wide sky')
  await makeCol.getByLabel('this picture only').fill('low rain clouds')
  await page.screenshot({ path: 'node_modules/.e2e/d281-make.png' })
  expect((await mine()).length).toBe(1)
  await makeCol.getByRole('button', { name: /'s wide sky ▶/ }).click()
  const cand = page.locator('[data-testid="anim-ref-candidates"] .anim-ref-cand[data-side="sky"]').first()
  await expect(cand).toBeVisible({ timeout: 40_000 })
  const job = (await mine()).find((j) => j.origin!.payload!.side === 'sky')!
  expect([job.recipe.width, job.recipe.height, job.recipe.mentions?.length ?? 0, /low rain clouds\.$/.test(job.recipe.prompt_text!), /cottage|Moor/.test(job.recipe.prompt_text!)]).toEqual([1536, 640, 0, true, false])
  const wide = (await cand.getAttribute('data-id'))!
  await cand.getByRole('button', { name: 'Use as the sky' }).click()
  await expect.poll(async () => (await ver()).pano?.sky_asset_id).toBe(wide)
  expect((await sky())?.asset_id).toBe(dome)                                                                                // taken, not put on
  await page.evaluate((id) => { location.hash = `#world/place/${id}/v1/clay/sky` }, place.id)
  await form.getByRole('button', { name: 'As a wide band' }).click()
  await expect.poll(async () => { const s = await sky(); return `${s?.kind} ${s?.asset_id} ${s?.horizon}` }).toBe(`band ${wide} 0.75`)
  await form.getByRole('button', { name: 'Read its horizon' }).click()                                                      // the stand-in engine's picture is one flat colour
  await expect(page.getByText(/No clear horizon in this picture/)).toBeVisible()
  await form.locator('input[data-land="brightness"]').fill('0.6'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await sky())?.brightness).toBe(0.6)
  expect((await ver()).pieces.length).toBe(1)
  // its ends: the picture as All round's
  await page.locator('[data-testid="sky-pictures"] .round-tile').and(page.locator(`[data-asset="${dome}"]`)).click()
  await expect.poll(async () => (await ver()).pano?.sky_asset_id).toBe(dome)
  await form.getByRole('button', { name: /Repaint its ends/ }).click()
  await expect(page.locator('[data-testid="round-strip"]')).toHaveAttribute('data-heading', '180')
  expect((await ver()).pano?.picture_asset_id).toBe(dome)
  // off
  await page.locator('[data-testid="world-clay-tabs"] button[data-tab="sky"]').click()
  await form.getByRole('button', { name: 'Take the sky off' }).click()
  await expect.poll(async () => (await ver()).pieces.length).toBe(0)
})

test("a place all round (D279): made from words with the settings shown, painted round a photograph whose lens is typed, dragged round and its band painted, turned, its depth read and stood, seen in 3D from its middle; each tool its own button, none starting another", async ({ page }) => {
  test.setTimeout(150_000)
  type Pano = { photo_asset_id: string | null; picture_asset_id: string | null; relief_asset_id: string | null; relief_from: string | null; piece_id: string | null; words: { prompt_text: string; seed: number }; around: { lens_deg: number | null }; seam: { band_at_deg: number; band_px: number }; stand: { eye_m: number } }
  type Ver = { pano: Pano | null; pieces: { id: string; preset: string; transform: { scale: number[] } }[] }
  const place = await api<{ id: string }>('POST', '/story/profiles', { name: `Quay ${Date.now().toString(36)}`, cls: 'place' })
  const ver = async () => (await api<{ versions: Ver[] }>('GET', `/story/profiles/${place.id}`)).versions[0]
  const mine = async () => (await api<{ items: { origin: { ref: string | null } | null; recipe: { kind: string; step?: string; prompt_text?: string; seeds?: number[] } }[] }>('GET', '/jobs')).items.filter((j) => j.origin?.ref === place.id)
  await openShell(page, `world/place/${place.id}/v1/clay/round`)
  const form = page.locator('[data-testid="place-round"]'), fold = (id: string) => page.locator(`[data-testid="round-${id}"]`)
  await expect(page.locator('[data-testid="world-clay-tabs"] button.active')).toHaveText('All round')
  await expect(form).toBeVisible()
  await expect(page.locator('[data-testid="round-centre"]')).toContainText('No picture all round yet')
  // from words: open on a place with none; its settings are the form's
  await fold('words').locator('.round-words[data-word="prompt_text"] textarea').fill('a stone quay at dusk, fishing boats')
  await fold('words').locator('.run-row[data-field="seed"] input').fill('41'); await page.keyboard.press('Enter')
  await expect(fold('words').locator('.run-row[data-field="steps"] input')).toBeDisabled()                                 // the fast model's are fixed, and it says so
  await expect.poll(async () => { const w = (await ver()).pano?.words; return `${w?.prompt_text} ${w?.seed}` }).toBe('a stone quay at dusk, fishing boats 41')
  await fold('words').getByRole('button', { name: 'Make the picture' }).click()
  await expect(page.locator('[data-testid="round-strip"]')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-testid="round-pictures"] .round-tile.active')).toHaveCount(1)
  const words = (await ver()).pano!.picture_asset_id!
  expect((await mine()).map((j) => `${j.recipe.kind} ${j.recipe.step} ${j.recipe.prompt_text} ${j.recipe.seeds}`)).toEqual(['panorama words a stone quay at dusk, fishing boats 41'])   // one job, by the settings shown
  // round a photograph: no lens yet, so it cannot run; typed, it can
  await fold('around').locator('summary').first().click()
  const around = fold('around').getByRole('button', { name: 'Paint round it' })
  await expect(around).toBeDisabled()
  await fold('around').getByRole('button', { name: 'Photograph…' }).click()
  await drawerHome(page, 'world/sketches')
  await page.locator('.dock .bin .bin-grid .w-tile .b-corner').first().click()
  await expect.poll(async () => !!(await ver()).pano?.photo_asset_id).toBe(true)
  await expect(around).toBeDisabled()
  await fold('around').locator('.run-row[data-field="lens_deg"] input').fill('65'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await ver()).pano?.around.lens_deg).toBe(65)
  await around.click()
  await expect.poll(async () => { const id = (await ver()).pano?.picture_asset_id; return !!id && id !== words }, { timeout: 30_000 }).toBe(true)
  await expect(page.locator('[data-testid="round-pictures"] .round-tile')).toHaveCount(2)
  // dragged: a quarter of the strip to the left brings 90° to the middle; the band taken there
  const strip = page.locator('[data-testid="round-strip"]')
  await expect(strip).toHaveAttribute('style', new RegExp((await ver()).pano!.picture_asset_id!))                  // the list has the new picture first; the strip is built anew with it, and a drag begun before that is lost
  const b = (await strip.boundingBox())!
  await page.mouse.move(b.x + b.width * 0.7, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * 0.45, b.y + b.height / 2, { steps: 6 })
  await page.mouse.up()
  const at = Number(await strip.getAttribute('data-heading'))
  expect(Math.abs(at - 90)).toBeLessThan(1)
  await page.screenshot({ path: 'node_modules/.e2e/d279-round.png' })
  await fold('seam').locator('summary').first().click()
  await fold('seam').getByRole('button', { name: /Take the middle/ }).click()
  await expect.poll(async () => (await ver()).pano?.seam.band_at_deg).toBe(at)
  const before = (await ver()).pano!.picture_asset_id
  await fold('seam').getByRole('button', { name: 'Paint the band' }).click()
  await expect.poll(async () => (await ver()).pano?.picture_asset_id !== before, { timeout: 30_000 }).toBe(true)
  // turned (no job), its depth read, stood
  const n = (await mine()).length
  await fold('turn').locator('summary').first().click()
  await page.getByRole('slider', { name: /what stands in the middle/ }).fill('45')
  await fold('turn').getByRole('button', { name: 'Turn it so' }).click()
  await expect(strip).toHaveAttribute('data-heading', '0')
  expect((await mine()).length).toBe(n)
  const picture = (await ver()).pano!.picture_asset_id
  await fold('stand').locator('summary').first().click()
  await expect(fold('stand').getByRole('button', { name: 'Stand it in the place' })).toBeDisabled()                        // no surface yet
  await fold('depth').locator('summary').first().click()
  await fold('depth').getByRole('button', { name: 'Read its depth' }).click()
  await expect.poll(async () => { const p = (await ver()).pano; return !!p?.relief_asset_id && p.relief_from === picture }, { timeout: 30_000 }).toBe(true)
  await fold('stand').locator('.run-row[data-field="eye_m"] input').fill('2'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await ver()).pano?.stand.eye_m).toBe(2)
  await fold('stand').getByRole('button', { name: 'Stand it in the place' }).click()
  await expect.poll(async () => (await ver()).pieces.map((x) => x.preset)).toEqual(['image'])
  const v = await ver()
  expect(v.pieces[0].id).toBe(v.pano!.piece_id)
  expect(v.pieces[0].transform.scale[0]).toBeCloseTo(2.5, 1)                                                              // 2 m over a ground 0.8 below the eye
  await expect(page.locator('[data-testid="stage-look"] canvas')).toBeVisible({ timeout: 20_000 })
  await expect.poll(async () => (await api<{ items: { purpose: string; bound: { profile_id: string } | null; cameras: { pos: number[] }[] }[] }>('GET', '/stages?purpose=bench')).items.find((s) => s.bound?.profile_id === place.id)?.cameras[0].pos.map((x) => Math.round(x * 10) / 10)).toEqual([0, 2, 0])
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/d279-stood.png' })
})

/** D283: a GLB of upright panels — each a middle, a width × height, a depth z, the way it faces — with or without a texture layout (a panel a column). */
function panelsGlb(panels: { w: number; y: [number, number]; z: number; back?: boolean }[], layout: boolean): Buffer {
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  panels.forEach((p, i) => {
    const x = p.w / 2, k = i * 4, u = [i / panels.length + 0.01, (i + 1) / panels.length - 0.01]
    pos.push(-x, p.y[0], p.z, x, p.y[0], p.z, x, p.y[1], p.z, -x, p.y[1], p.z); uv.push(u[0], 0.01, u[1], 0.01, u[1], 0.99, u[0], 0.99)
    idx.push(...(p.back ? [k, k + 2, k + 1, k, k + 3, k + 2] : [k, k + 1, k + 2, k, k + 2, k + 3]))
  })
  const n = pos.length / 3, at = (i: number) => pos.filter((_, k) => k % 3 === i), parts = [Buffer.from(new Float32Array(pos).buffer), Buffer.from(new Float32Array(uv).buffer), Buffer.from(new Uint32Array(idx).buffer)]
  const bin = Buffer.concat(parts), views = parts.map((b, i) => ({ buffer: 0, byteOffset: parts.slice(0, i).reduce((s, x) => s + x.length, 0), byteLength: b.length }))
  let json = JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0, ...(layout ? { TEXCOORD_0: 1 } : {}) }, indices: 2 }] }], buffers: [{ byteLength: bin.length }], bufferViews: views,
    accessors: [{ bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min: [0, 1, 2].map((i) => Math.min(...at(i))), max: [0, 1, 2].map((i) => Math.max(...at(i))) }, { bufferView: 1, componentType: 5126, count: n, type: 'VEC2' }, { bufferView: 2, componentType: 5125, count: idx.length, type: 'SCALAR' }] })
  while (json.length % 4) json += ' '
  const head = Buffer.alloc(12), c = (type: number, b: Buffer) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, b]) }, body = Buffer.concat([c(0x4e4f534a, Buffer.from(json)), c(0x004e4942, bin)])
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + body.length, 8)
  return Buffer.concat([head, body])
}

test("a picture cast onto a 3D model and a ground (D283): what the camera sees takes it — not what stands behind, faces away or lies behind a ridge — on the model's own layout and on one with none; a second cast keeps the first; a model's own texture back; every setting in Properties", async ({ page }) => {
  test.setTimeout(150_000)
  const tag = Date.now().toString(36), files = [join(tmpdir(), `loom2-e2e-cast-${tag}.png`), join(tmpdir(), `loom2-e2e-own-${tag}.glb`), join(tmpdir(), `loom2-e2e-bare-${tag}.glb`), join(tmpdir(), `loom2-e2e-cut-${tag}.png`)]
  writeFileSync(files[0], plainPng(640, 360, 0, (x) => (x < 320 ? [220, 20, 20] : [20, 20, 220])))                      // red on the left, blue on the right
  writeFileSync(files[3], plainPng(640, 360, 0, (x) => [20, 200, 20, x < 320 ? 0 : 255]))                                 // a cut-out: green on the right, clear on the left
  const panels = [{ w: 0.6, y: [0.3, 0.9] as [number, number], z: 0.5 }, { w: 2, y: [0, 1.2] as [number, number], z: -0.5 }, { w: 2, y: [0, 1.2] as [number, number], z: -0.6, back: true }]
  writeFileSync(files[1], panelsGlb(panels, true)); writeFileSync(files[2], panelsGlb(panels, false))
  const [pic, own, bare, cut] = (await api<{ items: { id: string }[] }>('POST', '/assets/import', { paths: files })).items.map((a) => a.id)
  await clayShot(page, `Cast ${tag}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible()
  type Surf = { kind: string; asset_id: string; layout: string; model_asset_id: string | null; texel_m: number; casts: { reach: string; angle_deg: number }[] }
  type Obj = { id: string; kind: string; name: string; surfaces: Record<string, Surf>; transform: object }
  type Cam = { id: string; pos: number[]; target: number[]; roll: number; focal_mm: number; sensor_mm: number }
  type Doc = { objects: Obj[]; cameras: Cam[]; active_camera: string }
  type Hook = { state: () => { current: Doc }; select: (id: string | null) => void; apply: (f: (d: Doc) => Doc, label: string) => void; beauty: (w: number, h: number) => Promise<Blob> }
  await page.evaluate(([own, bare]) => {
    const s = (window as unknown as { __loom2Stage: Hook }).__loom2Stage, at = (x: number) => ({ pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] })
    const thing = (id: string, name: string, x: number, more: object) => ({ id, name, kind: 'mesh', preset: null, asset_id: null, parent: null, parent_joint: null, locked: false, visible: true, colour_id: 0, surfaces: {}, transform: at(x), pieces: [], ...more }) as unknown as Obj
    const heights = Array.from({ length: 81 }, (_, i) => (Math.floor(i / 9) === 4 ? 1 : 0))                             // a ridge across the middle
    const ground = { shape: 'heights', strength: 1, size_m: 8, detail: 3, direction_deg: 0, steps: 5, seed: 1, level_m: 0, level_soft_m: 0, samples: 65, n: 9, heights, invert: false, smooth: 0, from_asset_id: null, from_name: '', paths: [] }
    s.apply((d) => ({ ...d, cameras: d.cameras.map((c, i) => (i ? c : { ...c, pos: [0, 0.6, 5], target: [0, 0.6, 0], roll: 0, focal_mm: 35, sensor_mm: 36 })), active_camera: d.cameras[0].id,
      objects: [thing('obj_own', 'Own', 0, { asset_id: own }), thing('obj_bare', 'Bare', 0, { asset_id: bare, visible: false }),
        thing('obj_land', 'Ridge', 0, { kind: 'prop', preset: 'ground', visible: false, ground, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [8, 1, 8] } })] }), 'the scene')
  }, [own, bare])
  const pick = (id: string) => page.evaluate((i) => { const h = (window as unknown as { __loom2Stage: Hook }).__loom2Stage
    h.apply((d) => ({ ...d, objects: d.objects.map((o) => ({ ...o, visible: o.id === i })) }), 'show one'); h.select(i) }, id)
  const surf = (id: string, face: string) => page.evaluate(([i, f]) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current.objects.find((o) => o.id === i)!.surfaces?.[f] ?? null, [id, face])
  const name = (c: number[]) => (c[0] > 150 && c[1] < 90 ? 'red' : c[2] > 150 && c[1] < 90 ? 'blue' : c[1] > 150 && c[0] < 90 ? 'green' : 'other')
  // the bake read at places of its layout (u across, v up)
  const read = async (aid: string, at: [number, number][]) => (await page.evaluate(async ([aid, at]) => {
    const q = new URLSearchParams(location.search), bmp = await createImageBitmap(await (await fetch(`http://127.0.0.1:${q.get('port')}/assets/${aid}/file`, { headers: { 'X-Loom-Token': q.get('token')! } })).blob())
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d')!; g.drawImage(bmp, 0, 0)
    return (at as [number, number][]).map(([u, v]) => [...g.getImageData(Math.floor(u * bmp.width), Math.floor((1 - v) * bmp.height), 1, 1).data])
  }, [aid, at] as const)).map(name)
  // … and the scene drawn from the cast's camera (the beauty pass), read at places of the frame
  const seen = async (at: [number, number][]) => (await page.evaluate(async (at) => {
    const bmp = await createImageBitmap(await (window as unknown as { __loom2Stage: Hook }).__loom2Stage.beauty(640, 360)), c = new OffscreenCanvas(640, 360), g = c.getContext('2d')!; g.drawImage(bmp, 0, 0)
    return (at as [number, number][]).map(([x, y]) => [...g.getImageData(Math.floor(x * 640), Math.floor(y * 360), 1, 1).data])
  }, at)).map(name)
  const fold = page.locator('[data-testid="project-fold"]'), bin = page.locator('.dock .bin')
  const cast = async (label: string, picture = pic) => {
    await fold.getByRole('button', { name: 'Cast a picture onto it…' }).click()
    await expect(bin.locator('.bin-bar .picking')).toContainText(`picking for: Cast onto ${label}`)
    await drawerHome(page, 'imports')
    await bin.locator(`.bin-grid .w-tile[data-id="${picture}"] .b-corner[aria-label="Cast onto ${label}"]`).click()
  }
  // the model with a layout of its own: every setting set in Properties
  await pick('obj_own')
  await fold.locator('summary').first().click()
  await expect(fold.locator('select[data-proj="reach"]')).toHaveValue('seen')
  await fold.locator('select[data-proj="under"]').selectOption('colour')
  await fold.locator('input[data-proj="colour"]').fill('#14c814')
  await fold.locator('input[data-proj="angle"]').fill('80')
  await fold.locator('select[data-proj="max"]').selectOption('1024')
  await cast('Own')
  await expect.poll(async () => (await surf('obj_own', 'all'))?.kind ?? null, { timeout: 30_000 }).toBe('projected')
  const a = (await surf('obj_own', 'all'))!
  expect([a.layout, a.model_asset_id, a.casts.length, a.casts[0].reach, a.casts[0].angle_deg]).toEqual(['own', own, 1, 'seen', 80])
  // the front panel all of it, the back one only past the front one's edge, the one facing away not at all
  expect(await read(a.asset_id, [[0.1, 0.5], [0.25, 0.5], [0.36, 0.5], [0.64, 0.5], [0.5, 0.5], [0.83, 0.5]])).toEqual(['red', 'blue', 'red', 'blue', 'green', 'green'])
  await expect(page.locator('[data-testid="model-surface"] summary').first()).toContainText('cast from a camera')
  expect(await seen([[0.47, 0.5], [0.53, 0.5], [0.36, 0.5], [0.64, 0.5]])).toEqual(['red', 'blue', 'red', 'blue'])   // the first frame has it: a render waits for its picture
  await page.screenshot({ path: 'node_modules/.e2e/d283-model.png' })
  // again, everything reached, over what it shows: two casts, the far side too
  await fold.locator('select[data-proj="under"]').selectOption('keep')
  await fold.locator('select[data-proj="reach"]').selectOption('all')
  await cast('Own')
  await expect.poll(async () => (await surf('obj_own', 'all'))?.casts.length ?? 0, { timeout: 30_000 }).toBe(2)
  expect(await read((await surf('obj_own', 'all'))!.asset_id, [[0.42, 0.5], [0.83, 0.5]])).not.toContain('green')
  // its own texture back
  await page.locator('[data-testid="model-surface"] select[data-surf="kind"]').selectOption('own')
  await expect.poll(async () => await surf('obj_own', 'all')).toBeNull()
  // the model with no layout: a patch a triangle, drawn the same
  await fold.locator('select[data-proj="reach"]').selectOption('seen')
  await fold.locator('select[data-proj="under"]').selectOption('colour')
  await pick('obj_bare')
  await cast('Bare')
  await expect.poll(async () => (await surf('obj_bare', 'all'))?.layout ?? null, { timeout: 30_000 }).toBe('triangles')
  expect(await seen([[0.47, 0.5], [0.53, 0.5], [0.36, 0.5], [0.64, 0.5]])).toEqual(['red', 'blue', 'red', 'blue'])   // the first frame has it: a render waits for its picture
  // a cut-out over it: its clear half takes nothing
  await fold.locator('select[data-proj="under"]').selectOption('keep')
  await cast('Bare', cut)
  await expect.poll(async () => (await surf('obj_bare', 'all'))?.casts.length ?? 0, { timeout: 30_000 }).toBe(2)
  expect(await seen([[0.47, 0.5], [0.53, 0.5], [0.36, 0.5], [0.64, 0.5]])).toEqual(['red', 'green', 'red', 'green'])
  await fold.locator('select[data-proj="under"]').selectOption('colour')
  // the ground: the slope towards the camera takes it, behind the ridge keeps its colour — with everything reached, not
  await pick('obj_land')
  await expect(fold.locator('select[data-proj="layout"]')).toHaveCount(0)                                              // a ground has one layout
  await cast('Ridge')
  await expect.poll(async () => (await surf('obj_land', 'top'))?.kind ?? null, { timeout: 30_000 }).toBe('projected')
  const land = (await surf('obj_land', 'top'))!
  expect(await read(land.asset_id, [[0.45, 0.42], [0.55, 0.42], [0.45, 0.75], [0.55, 0.6]])).toEqual(['red', 'blue', 'green', 'green'])
  await page.screenshot({ path: 'node_modules/.e2e/d283-ground.png' })
  await fold.locator('select[data-proj="reach"]').selectOption('all')
  await cast('Ridge')
  await expect.poll(async () => (await surf('obj_land', 'top'))!.asset_id !== land.asset_id, { timeout: 30_000 }).toBe(true)
  expect(await read((await surf('obj_land', 'top'))!.asset_id, [[0.45, 0.75], [0.55, 0.6]])).toEqual(['red', 'blue'])
  // kept with the scene
  await expect.poll(async () => (await api<{ items: { objects: Obj[] }[] }>('GET', '/stages')).items.some((s) => s.objects.some((o) => o.id === 'obj_bare' && o.surfaces.all?.model_asset_id === bare)), { timeout: 10_000 }).toBe(true)
})

test("renders for a job leave Clay's view alone (D284): a guide drawn while the view stands at its frame, the 3D model read once for both, a still asked for meanwhile right, and a render with Clay closed", async ({ page }) => {
  const file = join(tmpdir(), `loom2-e2e-two-${Date.now().toString(36)}.glb`)
  writeFileSync(file, panelsGlb([{ w: 0.8, y: [0, 1.4], z: 0 }], true))
  const mesh = (await api<{ items: { id: string }[] }>('POST', '/assets/import', { paths: [file] })).items[0].id
  let reads = 0
  page.on('request', (r) => { if (r.method() === 'GET' && r.url().includes(`/assets/${mesh}/file`)) reads++ })
  await clayShot(page, `Two ${Date.now().toString(36)}`)
  type Doc = { objects: object[]; cameras: { id: string }[]; active_camera: string; range: { start: number; end: number } }
  type Blobs = { blobs: Blob[] }
  type Hook = { state: () => { current: Doc; frame: number }; apply: (f: (d: Doc) => Doc, label: string) => void; meshes: () => { loaded: string[] }; worldOf: (id: string) => { pos: number[] } | null
    renderers: () => Promise<{ sequenceRenderer: (f: object[], w: number, h: number, kind: string, restore: Doc) => Promise<Blobs>; passRenderer: (cam: object, w: number, h: number) => Promise<{ blobs: { clay: Blob } }> }> }
  await page.evaluate((mesh) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.apply((d) => ({ ...d, range: { start: 0, end: 11 }, objects: [{ id: 'obj_two', name: 'Panel', kind: 'mesh', preset: null, asset_id: mesh, parent: null, parent_joint: null,
    locked: false, visible: true, colour_id: 0, surfaces: {}, pieces: [], transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] } }],
    cameras: d.cameras.map((c, i) => (i ? c : { ...c, pos: [0, 0.7, 5], target: [0, 0.7, 0], roll: 0, focal_mm: 35, sensor_mm: 36 })), active_camera: d.cameras[0].id }), 'the scene'), mesh)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.meshes().loaded.length)).toBe(1)
  const out = await page.evaluate(async () => {
    const s = (window as unknown as { __loom2Stage: Hook }).__loom2Stage, d = s.state().current, cam = d.cameras[0], r = await s.renderers()
    const at = (x: number): Doc => ({ ...d, objects: d.objects.map((o) => ({ ...o, transform: { pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] } })) })
    const text = async (b: Blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))].join()
    const frames = Array.from({ length: 12 }, (_, i) => ({ cam, doc: at(i * 0.15 - 0.8) }))                               // the panel walks across
    const alone = await text((await r.passRenderer(cam, 160, 90)).blobs.clay), walk = await Promise.all((await r.sequenceRenderer(frames, 160, 90, 'clay', d)).blobs.map(text))
    const seen = new Set<string>(); let going = true
    const watch = (async () => { while (going) { seen.add(JSON.stringify(s.worldOf('obj_two'))); await new Promise((ok) => setTimeout(ok, 0)) } })()
    const [again, still] = await Promise.all([r.sequenceRenderer(frames, 160, 90, 'clay', d), r.passRenderer(cam, 160, 90)])
    going = false; await watch
    return { places: seen.size, still: (await text(still.blobs.clay)) === alone, same: JSON.stringify(await Promise.all(again.blobs.map(text))) === JSON.stringify(walk), different: new Set(walk).size }
  })
  expect(out).toEqual({ places: 1, still: true, same: true, different: 12 })                                               // the view never moved; each render its own frames
  expect(reads).toBe(1)
  await page.locator('nav.tabs button.tab', { hasText: 'Bin' }).click()                                                    // no Clay on screen
  await expect(page.locator('canvas.stage-canvas:visible')).toHaveCount(0)
  expect(await page.evaluate(async () => { const s = (window as unknown as { __loom2Stage: Hook }).__loom2Stage, r = await s.renderers(); return (await r.passRenderer(s.state().current.cameras[0], 160, 90)).blobs.clay.size })).toBeGreaterThan(200)
})

test("the points of a ground's path and of a scatter dragged in the view (D285): on the ground's shape, not on what stands there; one more between two, one taken out; numbers; one undo step each", async ({ page }) => {
  await clayShot(page, `Points ${Date.now().toString(36)}`)
  type Obj = { id: string; name: string; ground?: { paths: { id: string; points: number[][] }[] } | null; scatter?: { points: number[][] } | null }
  type Doc = { objects: Obj[] }
  type Hook = { state: () => { current: Doc }; apply: (f: (d: Doc) => Doc, label: string) => void; select: (id: string | null) => void; frameAll: () => void; pathScreen: (id: string, i: number, path?: string) => { x: number; y: number } | null }
  await page.evaluate(() => {
    const s = (window as unknown as { __loom2Stage: Hook }).__loom2Stage
    const thing = (id: string, name: string, pos: number[], scale: number[], more: object) => ({ id, name, kind: 'prop', preset: 'block', asset_id: null, parent: null, parent_joint: null, locked: false, visible: true, colour_id: 0, surfaces: {}, transform: { pos, rot: [0, 0, 0], scale }, pieces: [], ...more }) as unknown as Obj
    const path = (id: string, points: number[][]) => ({ id, name: id, points, width: 0.6, smooth: false, lift: 0.02, visible: true, surface: { kind: 'colour', colour: '#aa3322' } })
    const ground = { shape: 'hills', strength: 1.5, size_m: 6, detail: 2, direction_deg: 0, steps: 5, seed: 3, level_m: 0, level_soft_m: 0, samples: 65, n: 0, heights: [], invert: false, smooth: 0, from_asset_id: null, from_name: '', paths: [path('path_a', [[-3, 1], [0, 1], [3, 1]]), path('path_b', [[-3, 3], [3, 3]])] }
    s.apply((d) => ({ ...d, objects: [{ ...thing('obj_g', 'Land', [0, 0, 0], [10, 1, 10], { preset: 'ground', ground }), transform: { pos: [0, 0, 0], rot: [0, 90, 0], scale: [10, 1, 10] } } as unknown as Obj,
      thing('obj_box', 'Box', [2.4, 0.4, 1.4], [0.8, 2.4, 0.8], {}),
      thing('obj_s', 'Trees', [0, 0, 0], [1, 1, 1], { kind: 'scatter', preset: null, scatter: { what: 'things', things: [], entities: [], actions: [], where: 'area', points: [[-3, -1], [3, -1], [3, -4], [-3, -4]], count: 5, seed: 1, heading: 'towards', spread: 0, offset: 0, speed: [1, 1], size: [1, 1], spacing: 0, sink: 0, tilt: 0, jitter: 1, across: 0, foot_lock: true } })] }), 'the scene')
    s.select('obj_g')
  })
  const obj = (id: string) => page.evaluate((i) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current.objects.find((o) => o.id === i)!, id)
  const a = async () => (await obj('obj_g')).ground!.paths[0].points, b = async () => (await obj('obj_g')).ground!.paths[1].points, s = async () => (await obj('obj_s')).scatter!.points
  const dot = async (id: string, i: number, path?: string) => { await expect.poll(() => page.evaluate(([id, i, p]) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.pathScreen(id as string, i as number, (p as string) || undefined), [id, i, path ?? '']), { timeout: 10_000 }).not.toBeNull()
    return (await page.evaluate(([id, i, p]) => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.pathScreen(id as string, i as number, (p as string) || undefined), [id, i, path ?? '']))! }
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 }); await page.mouse.move(to.x, to.y, { steps: 4 }); await page.mouse.up() }
  await page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.frameAll())
  await page.waitForTimeout(600)
  // the picked ground's points, on a ground turned a quarter: onto where another path's point is, the drag gives that point's place
  await drag(await dot('obj_g', 1, 'path_a'), await dot('obj_g', 0, 'path_b'))
  await expect.poll(async () => (await a())[1].map((v) => Math.round(v))).toEqual([-3, 3])
  expect((await a())[1][0]).toBeCloseTo(-3, 0); expect((await a())[0]).toEqual([-3, 1]); expect((await a())[2]).toEqual([3, 1]); expect(await b()).toEqual([[-3, 3], [3, 3]])
  const p = await dot('obj_g', 1, 'path_a'), q = await dot('obj_g', 0, 'path_b')
  expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(12)                                                                 // under the pointer, at the ground's height there
  await page.screenshot({ path: 'node_modules/.e2e/d285-ground.png' })
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await a())[1]).toEqual([0, 1])                                                              // one step
  // a click moves nothing; let go outside the ground: kept on its edge
  const c = await dot('obj_g', 0, 'path_a'); await page.mouse.click(c.x, c.y)
  expect((await a())[0]).toEqual([-3, 1])
  // the menu: one more, one less
  await page.mouse.click(c.x, c.y, { button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Add a point after 1' }).click()
  await expect.poll(a).toEqual([[-3, 1], [-1.5, 1], [0, 1], [3, 1]])
  const m = await dot('obj_g', 1, 'path_a'); await page.mouse.click(m.x, m.y, { button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: 'Remove point 2' }).click()
  await expect.poll(a).toEqual([[-3, 1], [0, 1], [3, 1]])
  // the same points as numbers, a value past the ground kept on it
  const fold = page.locator('[data-path="path_a"] [data-testid="points-fold"]')
  await fold.locator('summary').click()
  await fold.getByLabel('point 3 x').fill('40'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await a())[2]).toEqual([5, 1])
  await fold.getByRole('button', { name: 'add a point after 2' }).click()
  await expect.poll(async () => (await a()).length).toBe(4)
  await expect(fold.getByRole('button', { name: 'add a point after 4' })).toBeDisabled()
  expect(await fold.getByLabel('point 3 x').evaluate((e: HTMLInputElement) => e.clientWidth)).toBeGreaterThan(60)                  // -12.25 is read whole
  await fold.scrollIntoViewIfNeeded(); await page.screenshot({ path: 'node_modules/.e2e/d285-numbers.png' })
  // a scatter's corner; the ground's points are gone with its pick
  await page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.select('obj_s'))
  const to = await dot('obj_s', 0)
  expect(await page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.pathScreen('obj_g', 0, 'path_a'))).toBeNull()
  await drag(await dot('obj_s', 1), { x: (to.x + (await dot('obj_s', 1)).x) / 2, y: (to.y + (await dot('obj_s', 1)).y) / 2 })
  await expect.poll(async () => (await s())[1][0]).toBeLessThan(2)
  expect((await s()).filter((_, i) => i !== 1)).toEqual([[-3, -1], [3, -4], [-3, -4]])
  await page.screenshot({ path: 'node_modules/.e2e/d285-scatter.png' })
})

test("figures on uneven ground (D286): a scatter's figures go up a slope as they walk, level again when told; a clip put on a figure follows it too, switched in the clip's menu; the floor without a ground is as it was", async ({ page }) => {
  await clayShot(page, `Uphill ${Date.now().toString(36)}`)
  type Obj = { id: string; kind: string; transform: { pos: number[] }; pose?: { joints: Record<string, number[]> } | null; scatter?: { follow_ground?: boolean } | null }
  type Doc = { objects: Obj[]; tracks: Record<string, { follow_ground: boolean }[]>; range: { start: number; end: number } }
  type Hook = { state: () => { current: Doc }; apply: (f: (d: Doc) => Doc, label: string) => void; select: (id: string | null) => void; sampleAt: (f: number) => Promise<Doc> }
  const lib = page.locator('.motion-lib')
  const who = await addCharacter(page)
  await section(page, 'motion')
  await lib.locator('.motion-file-head', { hasText: 'test_rig' }).click()
  await lib.locator('.motion-clip', { hasText: 'Walk_RM' }).click()
  await lib.locator('label', { hasText: 'foot lock' }).locator('input').uncheck()                                // the test rig glides (as the motion library's test)
  await expect(lib.locator('label', { hasText: "follow the ground's shape" }).locator('input')).toBeChecked()
  await lib.locator('button', { hasText: new RegExp(`^Apply to ${who.name}`) }).click()
  await expect(page.locator('.tl-bar.block', { hasText: 'Walk_RM' })).toBeVisible()
  const clip = await page.evaluate(() => Object.values((window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current.tracks)[0][0] as unknown as { source: object })
  await page.evaluate((source) => {                                                                              // a slope one in four, rising to the front, and a scatter on it
    const s = (window as unknown as { __loom2Stage: Hook }).__loom2Stage
    const thing = (id: string, name: string, more: object) => ({ id, name, kind: 'prop', preset: 'block', asset_id: null, parent: null, parent_joint: null, locked: false, visible: true, colour_id: 0, surfaces: {}, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pieces: [], ...more }) as unknown as Obj
    const ground = { shape: 'heights', strength: 10, size_m: 6, detail: 2, direction_deg: 0, steps: 5, seed: 3, level_m: 0, level_soft_m: 0, samples: 65, n: 2, heights: [0, 0, 1, 1], invert: false, smooth: 0, from_asset_id: null, from_name: '', paths: [] }
    s.apply((d) => ({ ...d, objects: [...d.objects.map((o) => ({ ...o, transform: { ...o.transform, pos: [0, 0, 0] } })), thing('obj_g', 'Slope', { preset: 'ground', ground, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [40, 1, 40] } }),
      thing('obj_s', 'Passers', { kind: 'scatter', preset: null, scatter: { what: 'figures', things: [], entities: [], actions: [source], where: 'area', points: [[-3, -1], [3, -1], [3, -4], [-3, -4]], count: 4, seed: 1, heading: 'towards', spread: 0, offset: 0, speed: [1, 1], size: [1, 1], spacing: 0, sink: 0, tilt: 0, jitter: 1, across: 0, foot_lock: false, follow_ground: true } })] }), 'the slope')
    s.select('obj_s')
  }, clip.source)
  const at = (f: number) => page.evaluate(async (fr) => (await (window as unknown as { __loom2Stage: Hook }).__loom2Stage.sampleAt(fr)).objects.filter((o) => o.kind === 'mannequin'), f)
  /** Over the slope under the hips, how high each figure's floor is at a frame (metres): the crowd's, then the figure's own. */
  const over = async (f: number) => { const o = await at(f); const h = (x: Obj) => x.transform.pos[1] - x.transform.pos[2] / 4; return { crowd: o.filter((x) => x.id.includes('~')).map(h), own: h(o.find((x) => !x.id.includes('~'))!) } }
  const [a0, a24] = [await at(0), await at(24)]
  a0.forEach((o, i) => expect(a24[i].transform.pos[2] - o.transform.pos[2]).toBeGreaterThan(0.5))              // they walk up it
  const up = await over(24)
  expect(up.crowd).toHaveLength(4)
  for (const h of [...up.crowd, up.own]) expect(Math.abs(h)).toBeLessThan(0.15)
  // told to walk level: each at the height it started from
  await page.locator('[data-testid="scatter-fields"]').getByLabel('follow the ground').uncheck()
  await expect.poll(async () => Math.max(...(await over(24)).crowd)).toBeLessThan(-0.12)
  const flat = await at(24)
  a0.filter((o) => o.id.includes('~')).forEach((o) => expect(flat.find((x) => x.id === o.id)!.transform.pos[1]).toBeCloseTo(o.transform.pos[1], 1))
  await page.locator('[data-testid="scatter-fields"]').getByLabel('follow the ground').check()
  await expect.poll(async () => Math.min(...(await over(24)).crowd)).toBeGreaterThan(-0.12)
  // the figure's own clip, by its menu
  await page.locator('.tl-bar.block', { hasText: 'Walk_RM' }).click({ button: 'right' })
  await page.locator('.ctx-menu button', { hasText: "Follow the ground's shape" }).click()
  await expect.poll(async () => (await over(24)).own).toBeLessThan(-0.15)
  expect((await over(24)).crowd.every((h) => Math.abs(h) < 0.15)).toBe(true)
})

test("an imported film as a shot's clip (D287): For a shot ▸ The clip of … on a film opens its sheet; From here and To here set the stretch on the player, the line says what it will be, the job makes the clip the shot's own with its sound; from the Bin the same sheet makes a new shot in a frame of its own", async ({ page }) => {
  test.setTimeout(90_000)
  type V = { clip_id: string | null; takes: { kind: string; id: string; source: string }[] }
  type S = { id: string; name: string; versions: V[] }
  type C = { frames: number; fps: number; w: number; h: number; sound_path: string | null; asset_id: string }
  const film = (await api<{ items: { id: string }[] }>('POST', '/assets/import', { paths: [fileURLToPath(new URL('quay.mp4', import.meta.url))], suite: 'import' })).items[0].id
  const node = await api<{ id: string; shot_id: string }>('POST', '/story/flow/shots', { title: 'Quay', scene: 'new' })
  await page.goto(`${appUrl()}#clay/shot/${node.shot_id}/draft`)
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')
  await page.locator('.dock .dock-tabs button', { hasText: 'Bin' }).click()
  await drawerHome(page, 'imports')
  await thumbsLoaded(page, 1, `.dock .bin-grid .w-tile[data-id="${film}"] img`)                          // a film has a picture of its own
  await page.locator(`.dock .bin-grid .w-tile[data-id="${film}"]`).click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub', { hasText: 'For a shot' }).hover()
  await page.locator('.ctx-menu .ctx-menu button.item', { hasText: /^The clip of / }).click()
  const sheet = page.locator('[data-testid="film-sheet"]')
  await expect(sheet.locator('.film-name')).toHaveText('A clip of quay.mp4')
  const cost = sheet.locator('.run-cost')
  await expect(cost).toContainText('96 frames · 4.0 s · 640×360')                                       // all of it, before anything is set
  const player = sheet.locator('[data-testid="film-player"]')
  const seek = (s: number) => player.evaluate((el: HTMLVideoElement, t) => new Promise<void>((r) => { el.addEventListener('seeked', () => r(), { once: true }); el.currentTime = t }), s)
  await seek(1); await sheet.locator('[data-testid="film-from"]').click()
  await seek(3); await sheet.locator('[data-testid="film-to"]').click()
  await expect(cost).toContainText('48 frames · 2.0 s')
  await expect(sheet.locator('.film-use button.active')).toHaveText(/^the clip of /)
  await page.screenshot({ path: 'node_modules/.e2e/film-sheet.png' })
  await sheet.locator('[data-testid="film-go"]').click()
  await expect(sheet).toHaveCount(0)
  const shot = () => api<S>('GET', `/story/shots/${node.shot_id}`)
  await expect.poll(async () => (await shot()).versions[0].clip_id, { timeout: 30_000 }).toBeTruthy()
  const v = (await shot()).versions[0]
  expect(v.takes.at(-1)).toMatchObject({ kind: 'clip', id: v.clip_id, source: 'bin' })
  const clip = await api<C>('GET', `/clips/${v.clip_id}`)
  expect([clip.frames, clip.fps, clip.w, clip.h, !!clip.sound_path]).toEqual([48, 24, 640, 360, true])
  const ready = page.locator('.toast', { hasText: 'The clip of quay.mp4 is ready' })
  await ready.getByRole('button', { name: 'dismiss' }).click()                                          // the second clip says the same: only its own message may be there to press
  await expect(ready).toHaveCount(0)
  await expect(page.locator('[data-testid="shot-clip"]')).toHaveAttribute('src', new RegExp(v.clip_id!))         // no draft: Draft shows the clip the shot has
  await page.screenshot({ path: 'node_modules/.e2e/film-shot.png' })
  // the Bin's own way: a new shot of it, in a frame of another shape
  const before = new Set((await api<{ items: S[] }>('GET', '/story/shots')).items.map((s) => s.id))
  await page.locator('nav.tabs button.tab', { hasText: 'Bin' }).click()
  await openHome(page, 'imports')
  await contextChoose(page, page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${film}"]`), 'Make a clip of it…')
  await expect(sheet.locator('[data-field="w"]')).toHaveCount(0)                                        // the film's own frame: no size to set
  await sheet.locator('[data-field="size"] button', { hasText: 'whole' }).click()
  for (const [k, n] of [['w', '480'], ['h', '480'], ['end_s', '1']] as const) { const f = sheet.locator(`[data-field="${k}"] input`); await f.fill(n); await f.press('Enter') }
  await sheet.locator('[data-field="sound"] button').click()
  await expect(cost).toContainText('24 frames · 1.0 s · 480×480')
  await sheet.locator('.film-use button', { hasText: 'a new shot' }).click()
  await page.screenshot({ path: 'node_modules/.e2e/film-new.png' })
  await sheet.locator('[data-testid="film-go"]').click()
  let made: S | undefined
  await expect.poll(async () => { made = (await api<{ items: S[] }>('GET', '/story/shots')).items.find((s) => !before.has(s.id)); return made?.versions[0].clip_id }, { timeout: 30_000 }).toBeTruthy()
  const second = await api<C>('GET', `/clips/${made!.versions[0].clip_id}`)
  expect([second.frames, second.w, second.h, second.sound_path]).toEqual([24, 480, 480, null])
  await ready.locator('button', { hasText: 'Open the shot' }).click()
  await expect(page.locator('[data-testid="clay-layer"]')).toHaveAttribute('data-mode', 'draft')
  await expect(page).toHaveURL(new RegExp(made!.id))
})

// ---- proto05 wave 1 (D288): the new version's Storyboard room -------------------------------------------------------------------------------
type BoardNow = { board: { order: string[]; chapters: { name: string; first: string }[]; sizes: Record<string, string> }; keyframes: { id: string; picture: string; arrangement: string | null; happens: string; seconds: number; sketches: string[]; framing: { x: number; y: number; width: number } }[] }
const boardNow = () => api<BoardNow>('GET', '/board')
/** The new version on its Sketches, with `n` pictures of this scenario's own on the wall; the board is this scenario's too (what others kept is taken off). */
async function studio(page: import('@playwright/test').Page, n: number): Promise<string[]> {
  const had = (await boardNow()).board.order
  if (had.length) await api('POST', '/board/take-off', { ids: had })
  const pics: string[] = []
  for (let i = 0; i < n; i++) pics.push(await freePicture(`st${i}`))
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  if (pics.length) await expect(page.locator(`.st-sketch[data-id="${pics[pics.length - 1]}"]`)).toBeVisible()
  return pics
}
const barMenu = async (page: import('@playwright/test').Page, menu: string, entry: string) => {
  await page.locator('.st-menus button', { hasText: new RegExp(`^${menu}$`) }).click()
  await page.locator('.ctx-menu .item', { hasText: entry }).first().click()
}

/** Only one picture of it: the second column's *how many*. */
const oneAtATime = async (page: import('@playwright/test').Page) => page.locator('.st-model .stepper button[aria-label="fewer"]').click({ clickCount: 3 })
/** A part of the band's third column, unfolded. */
const unfold = async (page: import('@playwright/test').Page, part: 'basis' | 'look' | 'clay') => { const head = page.locator(`#st-part-${part} .st-part-head`); if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click(); return page.locator(`#st-part-${part}`) }

test('proto05: sketches kept on the board, put in order with their words, chapters and sizes, and taken off without a loss', async ({ page }) => {
  const [a, b, c] = await studio(page, 3)
  for (const id of [a, b, c]) { const s = page.locator(`.st-sketch[data-id="${id}"]`); await s.hover(); await s.locator('.st-keep').click(); await expect(s.locator('.st-number')).toBeVisible() }
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  const tiles = page.locator('.st-board .st-tile')
  await expect(tiles).toHaveCount(3)
  await tiles.nth(2).click()
  await barMenu(page, 'Board', 'Earlier')
  await expect.poll(async () => { const v = await boardNow(); return v.board.order.map((k) => v.keyframes.find((x) => x.id === k)!.picture) }).toEqual([a, c, b])
  await page.locator('.st-side textarea').first().fill('She takes the cup.')
  await page.locator('.st-side input[type=number]').fill('4.5')
  await expect.poll(async () => (await boardNow()).keyframes.find((k) => k.picture === c)).toMatchObject({ happens: 'She takes the cup.', seconds: 4.5 })
  await contextSub(page, tiles.nth(1), 'Size and chapter', 'Start a chapter here…')
  await page.locator('.modal input').fill('The café'); await page.locator('.modal button', { hasText: 'Start' }).click()
  await expect(page.locator('.st-chapter h3', { hasText: 'The café' })).toBeVisible()
  await tiles.nth(1).click()
  await barMenu(page, 'Board', 'Large on the board')
  await expect.poll(async () => Object.values((await boardNow()).board.sizes)).toEqual(['large'])
  await page.reload()                                                                                          // the board is the project's, not the window's
  await expect(page.locator('.frame.st')).toBeVisible()
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await expect(page.locator('.st-chapter h3', { hasText: 'The café' })).toBeVisible()
  await tiles.nth(1).click()
  await expect(page.locator('.st-side textarea').first()).toHaveValue('She takes the cup.')
  await contextChoose(page, tiles.nth(1), 'Take off the board')
  await expect(tiles).toHaveCount(2)
  await page.locator('.st-off summary').click()
  await page.locator('.st-off button', { hasText: 'Put back' }).first().click()
  await expect(tiles).toHaveCount(3)
  expect((await boardNow()).keyframes.find((k) => k.picture === c)).toMatchObject({ happens: 'She takes the cup.', seconds: 4.5 })
})

test('proto05: a keyframe opened, its framing moved with the mouse, painted and saved — it shows the new picture and keeps the old one', async ({ page }) => {
  const [a] = await studio(page, 1)
  await page.locator(`.st-sketch[data-id="${a}"]`).click()
  await page.keyboard.press('k')
  await expect.poll(async () => (await boardNow()).board.order.length).toBe(1)
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').dblclick()
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true })
  await barMenu(page, 'Image', 'Framing')
  await page.locator('.ctx-menu .ctx-menu .item, .ctx-menu ~ .ctx-menu .item', { hasText: 'Move the framing' }).first().click()
  const corner = page.locator('.st-framing-box i.se')
  const p = await centre(corner)
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.move(p.x - 120, p.y - 60, { steps: 4 }); await page.mouse.up()
  await expect.poll(async () => (await boardNow()).keyframes[0].framing.width).toBeLessThan(0.95)
  await barMenu(page, 'Image', 'Framing')
  await page.locator('.ctx-menu .ctx-menu .item, .ctx-menu ~ .ctx-menu .item', { hasText: 'Move the framing' }).first().click()       // out of the hand again
  await page.locator('.st-side .tabs2 button', { hasText: 'change' }).click()                                  // its own tools, in the right column
  await expect(page.locator('[data-testid="change-picture"]')).toBeVisible()
  await page.locator('.st-side .tabs2 button', { hasText: 'layers' }).click()
  await expect(page.locator('.st-kinds')).toBeVisible()
  await expect(page.locator('.st-columns')).toHaveCount(0)                                                     // under an open picture the band stays folded: the picture has the room
  await page.locator('.st-tools [data-tool="brush"]').click()
  const at = await centre(page.locator('.st-stage'))
  await page.mouse.move(at.x - 60, at.y); await page.mouse.down(); await page.mouse.move(at.x + 60, at.y + 20, { steps: 6 }); await page.mouse.up()
  await page.locator('.st-over button.primary', { hasText: 'Save' }).click()
  await expect.poll(async () => (await boardNow()).keyframes[0].picture !== a, { timeout: 30_000 }).toBe(true)
  expect((await boardNow()).keyframes[0].sketches).toContain(a)
  await expect(page.locator('.st-strip .st-tile')).toHaveCount(1)
  await page.locator('.st-over button', { hasText: 'Board' }).click()
  await expect(page.locator('.st-board')).toBeVisible()
})

test('proto05: Extend the picture opens its settings with the sides its framing needs', async ({ page }) => {
  const [a] = await studio(page, 1)                                                                             // 640 × 360
  await page.locator(`.st-sketch[data-id="${a}"]`).click()
  await page.keyboard.press('k')
  await expect.poll(async () => (await boardNow()).board.order.length).toBe(1)
  const k = (await boardNow()).keyframes[0]
  await api('PATCH', `/board/keyframes/${k.id}`, { changes: { framing: { ...k.framing, x: -0.25, y: -0.1, width: 1.5 } } })     // past the left, the right and mostly the lower edge
  await page.reload()
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').dblclick()
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true })
  const jobs = (await api<{ items: unknown[] }>('GET', '/jobs?limit=200')).items.length
  await page.locator('.st-side button', { hasText: 'Extend the picture' }).click()
  const grow = page.locator('[data-testid="change-picture"] .grow-grid input')
  await expect(grow).toHaveCount(4)
  expect(await grow.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['160', '48', '160', '144'])       // left, top, right, bottom, in steps of 16
  expect((await api<{ items: unknown[] }>('GET', '/jobs?limit=200')).items.length).toBe(jobs)                    // opened, not run
})

/** Two adjustment layers over the open picture, one drawn from its table and one from its numbers: after `leave` and `back` the picture has the
 *  same colours, and a change is drawn as it was before. A filter goes with the canvas that drew it (found by T4, 2026-12-29). The scenarios draw
 *  with WebGL2, which drew no adjustment layer until the same day; WebGPU is looked at by scripts/edit_headed_check.py adjback. */
async function adjustedAndBack(page: import('@playwright/test').Page, leave: () => Promise<void>, back: () => Promise<void>): Promise<() => Promise<number>> {
  type Ed = { getState: () => { extractor: (() => HTMLCanvasElement | null) | null; addLayer: (k: string, extra?: Record<string, unknown>) => unknown; updateNode: (id: string, p: Record<string, unknown>) => void; doc: { layers: { id: string; type?: string }[] } | null } }
  const colour = () => page.evaluate(() => {                                                                    // the middle of the picture as the editor draws it
    const c = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().extractor?.()
    return c ? [...c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data] : null
  })
  const far = (a: number[] | null, b: number[] | null) => (a && b ? Math.max(...a.map((v, i) => Math.abs(v - b[i]))) : 255)
  const turn = (brightness: number, hue: number) => page.evaluate(([b, h]) => {
    const s = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState()
    s.updateNode(s.doc!.layers.find((n) => n.type === 'brightness_contrast')!.id, { params: { brightness: b, contrast: 0 } })
    s.updateNode(s.doc!.layers.find((n) => n.type === 'hue_saturation')!.id, { params: { hue: h, saturation: 60, lightness: 0 } })
  }, [brightness, hue] as const)
  await expect.poll(async () => (await colour())?.[3], { timeout: 30_000 }).toBe(255)                             // the picture is there, not a clear canvas
  const plain = await colour()
  await page.evaluate(() => {
    const s = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState()
    s.addLayer('adjustment', { type: 'brightness_contrast', params: { brightness: 0, contrast: 0 } })
    s.addLayer('adjustment', { type: 'hue_saturation', params: { hue: 0, saturation: 0, lightness: 0 } })
  })
  await turn(-20, 200)
  await expect.poll(async () => far(await colour(), plain), { message: 'the adjustments are drawn' }).toBeGreaterThan(20)
  const other = await colour()
  await turn(25, 40)
  await expect.poll(async () => far(await colour(), other), { message: 'a change of them is drawn' }).toBeGreaterThan(20)
  const set = await colour()
  for (let i = 1; i <= 2; i++) {
    await leave()
    await expect(page.locator('.edit-canvas canvas')).toHaveCount(0)
    await back()
    await expect(page.locator('.edit-canvas canvas')).toBeVisible()
    await expect.poll(async () => far(await colour(), set), { message: 'the colours as they were left' }).toBeLessThanOrEqual(1)
    await turn(-20, 200)
    await expect.poll(async () => far(await colour(), other), { message: 'a change after coming back' }).toBeLessThanOrEqual(1)
    await turn(25, 40)
    await expect.poll(async () => far(await colour(), set)).toBeLessThanOrEqual(1)
    await expect(page.getByText('could not be shown')).toHaveCount(0)
  }
  return async () => far(await colour(), set)
}

test('a picture with adjustment layers, left for another place and come back to, looks as it did and still follows a change; so does it after the renderer is switched', async ({ page }) => {
  await openShell(page, 'world', { suite: 'edit', tool: 'brush', asset: await freePicture('adj') })
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true })
  const tab = (id: string) => page.locator(`nav.tabs button.tab[data-layer="${id}"]`).click()
  const changed = await adjustedAndBack(page, () => tab('bin'), () => tab('edit'))
  type Ed = { getState: () => { setRendererPref: (p: string) => void } }
  await page.evaluate(() => (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().setRendererPref('webgl'))     // the badge in the strip: a new canvas for the same picture
  await expect.poll(changed).toBeLessThanOrEqual(1)
  await expect(page.locator('.edit-canvas canvas')).toBeVisible()
  await expect(page.getByText('could not be shown')).toHaveCount(0)
})

test('the merged picture on WebGL2 keeps a half-transparent colour as it was painted (what Copy merged, Sample all layers and the PSD read)', async ({ page }) => {
  await openShell(page, 'world', { suite: 'edit', tool: 'brush', asset: await freePicture('half'), renderer: 'webgl' })
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true })
  type Ed = { getState: () => { extractor: (() => HTMLCanvasElement | null) | null; updateNode: (id: string, p: Record<string, unknown>) => void; doc: { layers: { id: string }[] } } }
  const colour = () => page.evaluate(() => { const c = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState().extractor?.(); return c ? [...c.getContext('2d')!.getImageData(c.width >> 1, c.height >> 1, 1, 1).data] : null })
  await expect.poll(async () => (await colour())?.[3], { timeout: 30_000 }).toBe(255)
  const full = (await colour())!
  await page.evaluate(() => { const s = (window as unknown as { __loom2Editor: Ed }).__loom2Editor.getState(); s.updateNode(s.doc.layers[0].id, { opacity: 0.4 }) })
  await expect.poll(async () => (await colour())![3]).toBe(102)
  const half = (await colour())!
  for (const i of [0, 1, 2]) expect(Math.abs(half[i] - full[i])).toBeLessThanOrEqual(3)                      // 8 bits at 40 %: at most 2 or 3 steps are lost
})

/** D294: the masks by mouse — what is on the screen (the overlay is not in the extractor's picture), the bar, and the store's own words. */
async function maskHands(page: import('@playwright/test').Page) {
  type S = { selection: { ctx: CanvasRenderingContext2D; width: number; height: number } | null; quickMask: boolean; editingMask: boolean; tool: string; brush: { color: string }; history: { label: string }[]; zoom: number; pan: { x: number; y: number }
    doc: { w: number; h: number }; setBrush: (b: Record<string, unknown>) => void }
  type W = { __loom2Editor: { getState: () => S } }
  await expect.poll(() => page.evaluate(() => { const s = (window as unknown as W).__loom2Editor?.getState() as (S & { extractor: unknown }) | undefined; return !!s?.doc && !!s.extractor }), { timeout: 30_000 }).toBe(true)
  await page.evaluate(() => (window as unknown as W).__loom2Editor.getState().setBrush({ size: 60, hardness: 1, flow: 1, opacity: 1, smoothing: 0 }))
  /** A place in the picture (0–1), in the window's pixels: the view's offset and the canvas's own place read now. */
  const at = (x: number, y: number) => page.evaluate(([fx, fy]) => { const s = (window as unknown as W).__loom2Editor.getState(), r = document.querySelector('.edit-canvas')!.getBoundingClientRect()
    return { x: r.left + s.pan.x + fx * s.doc.w * s.zoom, y: r.top + s.pan.y + fy * s.doc.h * s.zoom } }, [x, y] as const)
  const seen = async (x: number, y: number) => { const p = await at(x, y)
    const png = (await page.screenshot({ clip: { x: Math.round(p.x) - 1, y: Math.round(p.y) - 1, width: 3, height: 3 } })).toString('base64')
    return page.evaluate(async (b) => { const i = new Image(); i.src = `data:image/png;base64,${b}`; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 3; const g = c.getContext('2d')!; g.drawImage(i, 0, 0); return [...g.getImageData(1, 1, 1, 1).data].slice(0, 3) }, png) }
  return {
    at, seen, bar: page.locator('[data-testid="mask-bar"]'),
    stroke: async (y: number) => { const a = await at(0.3, y), b = await at(0.7, y); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 12 }); await page.mouse.up() },
    /** How the colour at half strength changes what was there. */
    red: (was: number[]) => [255, 32, 32].map((v, i) => Math.round((v + was[i]) / 2)),
    far: (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))),
    state: () => page.evaluate(() => { const s = (window as unknown as W).__loom2Editor.getState(); let on = 0
      if (s.selection) { const d = s.selection.ctx.getImageData(0, 0, s.selection.width, s.selection.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] * d[i + 3] > 127 * 255) on++; on = Math.round((on / (d.length / 4)) * 100) }
      return { quick: s.quickMask, mask: s.editingMask, tool: s.tool, colour: s.brush.color, selected: s.selection ? on : null, last: s.history[s.history.length - 1]?.label ?? '' } }),
  }
}

test('the quick mask is seen as it is painted, starts again with Delete, takes a fill, and gives the tool back (D294)', async ({ page }) => {
  await openShell(page, 'world', { suite: 'edit', tool: 'marquee', asset: await freePicture('quick') })
  const m = await maskHands(page)
  const plain = await m.seen(0.5, 0.5), corner = await m.seen(0.1, 0.1)
  await page.locator('.toolbox .quick-mask').click()                                                            // the icon among the tools; the strip has it too
  await expect(m.bar).toContainText('Quick mask')
  await expect(m.bar.locator('button[aria-pressed="true"]')).toHaveText('Select')
  expect(await m.state()).toMatchObject({ quick: true, tool: 'brush', selected: null })
  await m.stroke(0.5)                                                                                          // the first stroke is seen, and it selects
  await expect.poll(async () => m.far(await m.seen(0.5, 0.5), m.red(plain))).toBeLessThanOrEqual(4)
  expect(m.far(await m.seen(0.1, 0.1), corner)).toBeLessThanOrEqual(1)
  expect((await m.state()).selected).toBeGreaterThan(2)
  await page.keyboard.press('Delete')                                                                          // the mask, not the picture under it
  await expect.poll(async () => m.far(await m.seen(0.5, 0.5), plain)).toBeLessThanOrEqual(1)
  expect(await m.state()).toMatchObject({ quick: true, selected: null })
  await page.keyboard.press('Control+z')
  await expect.poll(async () => m.far(await m.seen(0.5, 0.5), m.red(plain))).toBeLessThanOrEqual(4)
  await page.keyboard.press('g')                                                                               // a fill is not held in by the mask it fills
  const p = await m.at(0.1, 0.1); await page.mouse.click(p.x, p.y)
  await expect.poll(async () => m.far(await m.seen(0.1, 0.1), m.red(corner))).toBeLessThanOrEqual(4)
  expect((await m.state()).selected).toBe(100)
  await page.keyboard.press('Control+z'); await page.keyboard.press('b')
  await m.bar.locator('[data-testid="mask-settings"]').click()                                                 // every setting of the colour behind one fold
  await m.bar.locator('button', { hasText: 'what is not' }).click()
  await expect.poll(async () => [m.far(await m.seen(0.5, 0.5), plain) <= 1, m.far(await m.seen(0.1, 0.1), m.red(corner)) <= 4]).toEqual([true, true])
  await m.bar.locator('button', { hasText: 'defaults' }).click()
  await m.bar.locator('[data-testid="mask-done"]').click()
  await expect(m.bar).toHaveCount(0)
  const left = await m.state()
  expect(left).toMatchObject({ quick: false, tool: 'marquee' }); expect(left.selected).toBeGreaterThan(2)
})

test('proto05: a quick mask becomes a layer mask in the Storyboard room; the bar says what each stroke does, and the picture stays where it is', async ({ page }) => {
  const [a] = await studio(page, 1)
  await page.locator(`.st-sketch[data-id="${a}"]`).dblclick()
  const m = await maskHands(page)
  await page.locator('.st-tools [data-tool="marquee"]').click()
  const top = async () => Math.round((await m.at(0, 0)).y)
  await expect.poll(async () => { const t = await top(); await page.waitForTimeout(100); return (await top()) - t }).toBe(0)
  const before = await top(), options = (await page.locator('.st-options').boundingBox())!.height
  await expect(page.locator('.st-tools .quick-mask svg')).toBeVisible()
  await page.locator('.st-zoom button[aria-label="Quick mask"]').click()
  await expect(page.locator('.st-tools .quick-mask')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => (await page.locator('.st-options').boundingBox())!.height).toBeGreaterThan(options)   // the brush's options take two rows
  await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1)
  const plain = await m.seen(0.5, 0.3)
  await m.stroke(0.5)
  await m.bar.locator('button', { hasText: 'To a layer mask' }).click()                                        // shows what was selected, and the selection goes with it
  await expect(m.bar).toContainText('Mask ·')
  expect(await m.state()).toMatchObject({ quick: false, mask: true, tool: 'brush', selected: null, last: 'mask from selection' })
  await expect(m.bar.locator('button[aria-pressed="true"]')).toHaveText('Show')
  expect(m.far(await m.seen(0.5, 0.3), plain)).toBeGreaterThan(20)                                             // hidden there
  await m.stroke(0.3)
  await expect.poll(async () => m.far(await m.seen(0.5, 0.3), plain)).toBeLessThanOrEqual(1)                    // and shown again by the first stroke
  await m.bar.locator('button', { hasText: 'Invert' }).click()
  await expect.poll(async () => m.far(await m.seen(0.5, 0.3), plain)).toBeGreaterThan(20)
  await m.bar.locator('button', { hasText: 'Hide' }).click(); expect((await m.state()).colour).toBe('#000000')
  await m.bar.locator('button', { hasText: 'Alone' }).click()
  await expect.poll(async () => m.far(await m.seen(0.5, 0.3), [0, 0, 0])).toBeLessThanOrEqual(1)
  await m.bar.locator('[data-testid="mask-done"]').click()                                                     // Done from the grey view too
  await expect(m.bar).toHaveCount(0)
  expect(await m.state()).toMatchObject({ mask: false })
  await page.locator('.st-menus button', { hasText: /^Layer$/ }).click(); await page.locator('.ctx-menu .item', { hasText: /^Mask/ }).first().hover()
  await expect(page.locator('.ctx-menu button.item', { hasText: 'Invert mask' })).toBeVisible()
})

test('proto05: a picture with adjustment layers in the Storyboard room, left for the Bin and come back to', async ({ page }) => {
  const [a] = await studio(page, 1)
  await page.locator(`.st-sketch[data-id="${a}"]`).dblclick()
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true })
  const room = (name: string) => page.locator('.st-rooms button', { hasText: name }).click()
  await adjustedAndBack(page, () => room('Bin'), () => room('Storyboard'))
})

test('proto05: a picture made from words and a basis lands on the Sketches; the band shows its settings beside the words, and folds to its selector', async ({ page }) => {
  const [a] = await studio(page, 1)
  await contextChoose(page, page.locator(`.st-sketch[data-id="${a}"]`), 'Change by words')
  await expect(page.locator('.st-chosen .st-ref')).toHaveCount(1)
  await page.locator('#st-words').fill('the same room at night')
  await oneAtATime(page)
  await expect(page.locator('.st-model .gen-form').first()).toBeVisible()                                       // nothing to unfold for the model and its settings
  await page.locator('.st-kinds button[data-kind="picture"]').click()                                         // folded: the selector alone
  await expect(page.locator('.st-columns')).toHaveCount(0)
  await expect(page.locator('.st-make-row button')).toHaveCount(4)
  await page.locator('.st-kinds button[data-kind="picture"]').click()                                         // open again, as it was
  await expect(page.locator('#st-words')).toHaveValue('the same room at night')
  await expect(page.locator('.st-chosen .st-ref')).toHaveCount(1)
  await page.locator('.st-make button.primary').click()
  type J = { id: string; kind: string; status: string; recipe: { prompt_text?: string; refs?: { asset_id: string }[] }; result?: { assets?: string[] } | null }
  await expect.poll(async () => (await api<{ items: J[] }>('GET', '/jobs')).items.find((j) => j.kind === 't2i')?.status, { timeout: 30_000 }).toBe('done')
  const j = (await api<{ items: J[] }>('GET', '/jobs')).items.find((x) => x.kind === 't2i')!
  expect(j.recipe).toMatchObject({ prompt_text: 'the same room at night', refs: [{ asset_id: a }] })
  await expect(page.locator('.st-sketch').first()).toBeVisible()
  await expect(page.locator('.st-sketch.coming')).toHaveCount(0)
})

test('proto05: the band makes a picture, a place, a character or a prop: each keeps its own words and shape, and the camera stands with the fields only', async ({ page }) => {
  await studio(page, 0)
  const kind = (k: string) => page.locator(`.st-kinds button[data-kind="${k}"]`), words = page.locator('#st-words'), prompt = page.locator('.st-prompt'), tag = Date.now().toString(36)
  await words.fill(`a bookshop in the morning ${tag}`)
  await expect(prompt.locator('summary', { hasText: 'Camera' })).toHaveCount(0)                                  // in one box: no camera
  await expect(page.locator('.st-columns').getByText('Camera', { exact: true })).toHaveCount(0)                   // … nor anywhere else in the band
  await kind('character').click()
  await expect(words).toHaveValue('')
  await expect(prompt.locator('summary', { hasText: 'Camera' })).toBeVisible()                                   // field by field: there it is
  await words.fill(`an old man in a grey cardigan ${tag}`)
  await prompt.locator('.st-ways button', { hasText: 'full body' }).click()
  await expect(prompt.locator('.st-ways button.active')).toHaveText('full body')
  await kind('place').click()
  await expect(words).toHaveValue('')
  await expect(prompt.locator('.st-people')).toHaveCount(0)                                                       // nobody is in a place
  await kind('character').click()
  await expect(words).toHaveValue(`an old man in a grey cardigan ${tag}`)
  await oneAtATime(page)
  type J = { kind: string; status: string; recipe: { width: number; height: number; prompt?: unknown }; origin?: { payload?: { making?: string } } }
  const mine = async () => (await api<{ items: J[] }>('GET', '/jobs')).items.filter((j) => j.kind === 't2i' && JSON.stringify(j.recipe).includes(tag))
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await mine()).map((j) => j.status), { timeout: 30_000 }).toEqual(['done'])
  const [j] = await mine()
  expect(j.recipe.height).toBeGreaterThan(j.recipe.width)                                                         // upright, for somebody
  expect(JSON.stringify(j.recipe)).toContain('an old man in a grey cardigan')
  expect(JSON.stringify(j.recipe)).not.toContain('bookshop')
  expect(j.origin?.payload?.making).toBe('character')
  await kind('picture').click()
  await expect(words).toHaveValue(`a bookshop in the morning ${tag}`)
  // More like this knows what it was made as
  const made = (await api<{ items: { asset: { id: string; prompt_text: string | null } }[] }>('GET', '/board/wall?limit=20')).items.find((i) => i.asset.prompt_text?.includes(tag))!.asset.id
  await contextChoose(page, page.locator(`.st-sketch[data-id="${made}"]`), 'More like this')
  await expect(kind('character')).toHaveClass(/active/)
  await expect(words).toHaveValue(`an old man in a grey cardigan ${tag}`)
})

test('proto05: basis pictures come from the small Bin in the band: a click puts one in, another takes it out, and nothing stands there for the ones not chosen', async ({ page }) => {
  const [a, b] = await studio(page, 2), bin = page.getByTestId('small-bin'), chosen = page.locator('.st-chosen .st-ref')
  await expect(chosen).toHaveCount(0)
  await expect(page.locator('.st-chosen')).toHaveCount(0)
  await bin.locator('.st-home', { hasText: 'Imports' }).click()                                                  // where a picture from the disk is
  const small = (id: string) => bin.locator(`button[data-id="${id}"]`)
  await small(a).click(); await small(b).click()
  await expect(chosen).toHaveCount(2)
  await expect(small(a)).toHaveAttribute('aria-pressed', 'true')
  await contextChoose(page, chosen.nth(1), 'Make it the first')
  await expect(chosen.first()).toHaveAttribute('data-id', b)
  await small(b).click()
  await expect(chosen).toHaveCount(1)
  await chosen.first().locator('button[aria-label="remove basis picture 1"]').click()
  await expect(page.locator('.st-chosen')).toHaveCount(0)
})

test('proto05: a picture is looked at large from its small icon: closer, moved, the next one, what is known about it, and nothing behind it is touched', async ({ page }) => {
  const [, b] = await studio(page, 2), viewer = page.locator('.viewer'), scale = async () => parseInt((await viewer.locator('.viewer-scale').textContent())!)
  const row = await page.locator('.st-sketch[data-id]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id!)), a = row[row.indexOf(b) + 1]      // as the wall has them: two of one second stand by their ids
  await inSketches(page, b).hover()
  await inSketches(page, b).locator('.eye').first().click()
  await expect(viewer).toHaveAttribute('data-id', b)
  await expect(page.locator('.st-sketch.picked')).toHaveCount(0)                                                  // looking is not picking
  await expect(viewer.locator('.viewer-facts')).toContainText('640 × 360')
  const img = viewer.locator('.viewer-view img'), at = () => img.evaluate((e) => e.getBoundingClientRect().toJSON() as { x: number; y: number; width: number })
  await expect(img).toBeVisible()
  const was = await scale(), p = await centre(viewer.locator('.viewer-view'))
  await page.mouse.move(p.x, p.y); await page.mouse.wheel(0, -400)
  await expect.poll(scale).toBeGreaterThan(was)
  const before = await at()
  await page.mouse.down(); await page.mouse.move(p.x + 90, p.y + 40, { steps: 4 }); await page.mouse.up()
  await expect.poll(async () => Math.round((await at()).x - before.x)).toBe(90)
  await viewer.locator('button', { hasText: '1:1' }).click()
  await expect.poll(scale).toBe(100)
  await page.keyboard.press('ArrowRight')
  await expect(viewer).toHaveAttribute('data-id', a)
  await page.keyboard.press('k')                                                                                  // the board's key does nothing here
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  expect((await boardNow()).board.order).toEqual([])
  await inSketches(page, a).click()                                                                                 // and from the menu
  await barMenu(page, 'Image', 'Look at it large')
  await expect(viewer).toHaveAttribute('data-id', a)
  await viewer.locator('button[aria-label="close the picture"]').click()
  await expect(viewer).toHaveCount(0)
})

test('proto05: a picture is edited from its pencil or from the large look; the tools fit their column at any height; a change takes its basis pictures from the small Bin', async ({ page }) => {
  const [a, b, c] = await studio(page, 3), tools = page.locator('.st-tools'), change = page.getByTestId('change-picture')
  await inSketches(page, a).hover()
  await inSketches(page, a).locator('.st-keep').click()                                                            // one of them on the board
  await expect.poll(async () => (await boardNow()).board.order.length).toBe(1)
  await inSketches(page, b).hover()
  await inSketches(page, b).locator('.eye.pen').click()
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true })
  await expect(page.locator('.st-side .tabs2 button').first()).toHaveText('info')
  for (const [height, columns] of [[900, '1'], [620, '2'], [420, '3']] as const) {                                      // every icon whole and inside, no scrollbar
    await page.setViewportSize({ width: 1500, height })
    await expect(tools).toHaveAttribute('data-columns', columns)
    expect(await tools.evaluate((el) => { const o = el.getBoundingClientRect(); return [...el.querySelectorAll('.tool')].filter((t) => { const r = t.getBoundingClientRect(); return r.width < 30 || r.right > o.right || r.bottom > o.bottom }).length + (el.scrollHeight > el.clientHeight ? 1 : 0) })).toBe(0)
  }
  await page.setViewportSize({ width: 1500, height: 900 })
  await expect(tools).toHaveAttribute('data-columns', '1')
  await expect(page.locator('#crash')).toHaveCount(0)
  await tools.locator('[data-tool="wand"]').click()                                                                // was behind More tools
  await expect(page.locator('.st-tool-name')).toHaveText('Magic wand')
  await barMenu(page, 'Select', 'All')
  await page.locator('.st-side .tabs2 button', { hasText: 'change' }).click()
  await change.locator('.segmented button', { hasText: 'Inpaint' }).first().click()
  await expect(change.locator('.ref-slot')).toHaveCount(0)                                                         // no boxes for pictures not chosen
  await expect(change.locator('.st-chosen')).toHaveCount(0)
  const imports = change.locator('.st-home', { hasText: 'Imports' })
  if ((await change.locator(`button[data-id="${c}"]`).count()) === 0) await imports.click()
  await change.locator(`.st-bin-one button[data-id="${c}"]`).click()
  await expect(change.locator('.st-chosen .st-ref')).toHaveCount(1)
  await page.locator('#st-change-words').fill('a red door in it')
  await change.locator('button', { hasText: /▶ Inpaint/ }).click()
  await expect.poll(async () => (await jobsOf('ai')).filter((j) => j.recipe.prompt_text === 'a red door in it').map((j) => j.recipe.refs?.map((r) => r.asset_id))).toContainEqual([c])
  await change.locator(`.st-bin-one button[data-id="${c}"]`).click()                                               // and out again
  await expect(change.locator('.st-chosen')).toHaveCount(0)
  // from the large look a keyframe's picture opens as the keyframe's
  await page.locator('.st-over button', { hasText: 'Sketches' }).first().click()
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').first().hover()
  await page.locator('.st-board .st-tile .eye').first().click()
  await page.locator('.viewer-bar button', { hasText: 'Edit' }).click()
  await expect(page.locator('.viewer')).toHaveCount(0)
  await expect(page.locator('.st-side .tabs2 button').first()).toHaveText('keyframe')
})

// ---- proto05 wave 2 (D295): the Cast --------------------------------------------------------------------------------------------------------------
type CastNow = { members: { id: string; name: string; cls: string; current: string; versions: { id: string; label: string; chosen: boolean; appearance: string; outfit: string; colours: { hex: string; object: string }[]; basis: { asset_id: string; shows: string; cut_from: string | null }[] }[] }[]
  keyframes: { keyframe: string; picture: string; who: { member: string; version: string; how: string; older: string[]; left: boolean; box: number[] | null }[] }[] }
const castNow = () => api<CastNow>('GET', '/cast')
const answer = async (page: import('@playwright/test').Page, text: string) => { await page.locator('.modal.ask input').fill(text); await page.locator('.modal.ask button.primary').click() }
const inSketches = (page: import('@playwright/test').Page, id: string) => page.locator(`.st-sketch[data-id="${id}"]`)

test('proto05: somebody comes into the cast from a sketch, gets a basis, a second version and words, and is found in the keyframes', async ({ page }) => {
  const [a, b, c] = await studio(page, 3), name = `Mara ${Date.now().toString(36)}`
  for (const id of [b, c]) { await inSketches(page, id).click(); await page.keyboard.press('k'); await expect(inSketches(page, id).locator('.st-number')).toBeVisible() }
  await contextSub(page, inSketches(page, a), 'Add to the cast', 'New character')
  await answer(page, name)
  await page.locator('.toast', { hasText: `${name} is in the cast` }).locator('button', { hasText: /^Show$/ }).click()   // not the keeping's “Show the board”
  await expect(page.locator('.st-member.active')).toContainText(name)
  const me = async () => (await castNow()).members.find((m) => m.name === name)!
  const basis = page.locator('.st-basis-row .st-part')
  await expect(basis).toHaveCount(1)
  // the basis: more pictures, their order, what each shows
  await page.locator('.st-add-basis button').click()
  await page.locator('.ctx-menu button.item', { hasText: 'Add from the board' }).click()
  await page.locator(`.st-offer button[data-id="${c}"]`).click()
  await expect(basis).toHaveCount(2)
  await contextChoose(page, page.locator(`.st-basis-row .st-part[data-id="${c}"]`), 'Make it the first')
  await expect.poll(async () => (await me()).versions[0].basis.map((x) => x.asset_id)).toEqual([c, a])
  await page.locator('.st-basis-one input').nth(1).fill('From the front')
  await page.locator('.st-basis-one input').nth(1).press('Enter')
  await expect.poll(async () => (await me()).versions[0].basis.map((x) => x.shows)).toEqual(['', 'front'])
  // one opened, changed and saved: the new one takes its place, and can be undone
  await page.locator(`.st-basis-row .st-part[data-id="${a}"]`).dblclick()
  await expect(page.locator('.st-canvas .st-over b')).toHaveText(`Basis of ${name}`)
  await expect(page.getByTestId('basis-panel')).toContainText('From the front')
  await expect(page.locator('.st-stage canvas').first()).toBeVisible()
  await barMenu(page, 'Layer', 'New layer')
  await page.locator('.st-canvas .st-over button.primary').click()
  await expect(page.locator('.toast', { hasText: `${name} is drawn from the new one now` })).toBeVisible({ timeout: 20_000 })
  await expect.poll(async () => { const b = (await me()).versions[0].basis; return [b.length, b[0].asset_id === c, b[1].asset_id !== a, b[1].shows] }).toEqual([2, true, true, 'front'])
  await page.locator('.toast', { hasText: 'is drawn from the new one now' }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(async () => (await me()).versions[0].basis.map((x) => x.asset_id)).toEqual([c, a])
  await page.locator('.st-canvas .st-over button', { hasText: 'Cast' }).click()
  await expect(basis).toHaveCount(2)
  // the words, written by field
  await page.locator('#st-m-look').fill('a wiry woman, short black hair')
  await page.locator('#st-m-wears').fill('a yellow raincoat')
  await expect.poll(async () => (await me()).versions[0]).toMatchObject({ appearance: 'a wiry woman, short black hair', outfit: 'a yellow raincoat' })
  // said to be in both keyframes: side by side, in the order of the board
  await page.locator('.st-also summary').click()
  await page.locator('.st-also-one').first().click()
  await expect(page.locator('.st-cast-part[aria-label="side by side"] .st-part')).toHaveCount(1)
  if (!(await page.locator('.st-also[open]').count())) await page.locator('.st-also summary').click()
  await page.locator('.st-also-one').first().click()
  const parts = page.locator('.st-cast-part[aria-label="side by side"] .st-part')
  await expect(parts).toHaveCount(2)
  await expect(parts.nth(1).locator('.st-number')).toHaveText('2')
  await expect(parts.first().locator('img')).toHaveJSProperty('complete', true)
  expect(await parts.first().locator('img').evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  // another version, asked for in the second keyframe: that one was made with an older one, until it is left as it is
  await page.locator('.st-over button', { hasText: 'New version' }).click()
  await answer(page, 'soaked')
  await expect(page.locator('.st-over button', { hasText: 'Version: soaked' })).toBeVisible()
  expect((await me()).versions[1]).toMatchObject({ label: 'soaked', outfit: 'a yellow raincoat', basis: [{ asset_id: c }, { asset_id: a }] })
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').nth(1).click()
  await page.locator('.st-who select').selectOption({ label: 'soaked' })
  await expect(page.locator('.st-who .older small')).toHaveText('should be: soaked')
  await page.locator('.st-who button', { hasText: name }).first().click()                                      // … and back to them in the Cast
  await expect(page.locator('.st-part.older')).toHaveCount(1)
  await page.locator('.st-older button', { hasText: 'Pick it' }).click()
  await page.locator('.st-older button', { hasText: 'Leave it as it is' }).click()
  await expect(page.locator('.st-part.older')).toHaveCount(0)
  await expect(parts.nth(1)).toContainText('left as it is')
  await contextChoose(page, parts.nth(1), 'They are not in it')
  await expect(parts).toHaveCount(1)
  // out of the cast: the pictures stay
  await barMenu(page, 'Cast', 'Take out of the cast')
  await page.locator('.modal.ask button.danger').click()
  await expect.poll(async () => (await castNow()).members.some((m) => m.name === name)).toBe(false)
  expect((await boardNow()).board.order.length).toBe(2)
})

/** Where the open keyframe's framing stands, once the next frame is drawn: a tool with a lower option bar moves the canvas up, and the editor puts
 *  the picture back in the frame after it (a box read before that was 15 px too high, 2026-12-30). */
async function framingBox(page: Page) { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); return (await page.locator('.st-framing-box').boundingBox())! }
test('proto05: a click finds the outline of a thing in an open picture; it goes into the cast, is somebody, or opens the settings for changing it', async ({ page }) => {
  const [a] = await studio(page, 1), stamp = Date.now().toString(36), name = `Mara ${stamp}`, joe = `Joe ${stamp}`
  await api('POST', '/story/profiles', { name: joe, cls: 'character' })
  await inSketches(page, a).click(); await page.keyboard.press('k')
  await expect(inSketches(page, a).locator('.st-number')).toBeVisible()
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').first().dblclick()
  const canvas = page.locator('.st-stage canvas').first(), bar = page.getByTestId('pick-bar')
  await expect(canvas).toBeVisible()
  await page.locator('.st-tools [data-tool="ai"]').click()
  const looks = async () => (await api<{ items: { recipe: { kind: string; points?: unknown[] }; status: string; result?: { selection?: { coverage: number } } }[] }>('GET', '/jobs?limit=200')).items.filter((j) => j.recipe.kind === 'segment')
  const before = (await looks()).length
  /** A click on the picture, as parts of it; the picture stands where its framing is drawn (a keyframe's, the whole picture here). */
  const at = async (x: number, y: number) => { const b = await framingBox(page); await page.mouse.click(b.x + b.width * x, b.y + b.height * y) }
  const found = async (n: number) => { await expect.poll(async () => (await looks()).filter((j) => j.status === 'done').length).toBe(before + n); await expect(bar).toContainText('Picked') }
  await at(0.3, 0.5); await found(1)
  // a part left out, by the mouse alone
  await page.getByTestId('pick-options').locator('button', { hasText: 'click leaves it out' }).click()
  await at(0.3, 0.4); await found(2)
  const covers = async (clicks: number) => (await looks()).find((j) => j.recipe.points?.length === clicks)!.result!.selection!.coverage
  const [less, whole] = [await covers(2), await covers(1)]
  expect(less).toBeLessThan(whole)
  await page.getByTestId('pick-options').locator('button', { hasText: 'click takes it' }).click()
  // into the cast, cut out
  await bar.locator('button', { hasText: 'Add to the cast' }).click()
  const form = page.getByTestId('add-to-cast')
  await expect(form.locator('button.primary')).toBeDisabled()
  await form.locator('#st-add-name').fill(name)
  await form.locator('#st-add-shows').fill('From the front')
  await form.locator('button.primary').click()
  await expect(page.locator('.toast', { hasText: `${name} is in the cast` })).toBeVisible()
  const me = async () => (await castNow()).members.find((m) => m.name === name)!
  const seen = async (n: string) => { const c = await castNow(), id = c.members.find((m) => m.name === n)!.id; return c.keyframes.find((k) => k.picture === a)?.who.find((w) => w.member === id)?.box ?? null }
  expect((await me()).versions[0].basis).toMatchObject([{ shows: 'front', cut_from: a }])
  const box = (await seen(name))!
  for (const [i, want] of [0.2, 0.25, 0.4, 0.75].entries()) expect(Math.abs(box[i] - want)).toBeLessThan(0.02)          // where the click was, not the whole picture
  // the next click picks the next one, who is Joe
  await at(0.75, 0.5); await found(3)
  await bar.locator('button', { hasText: 'This is' }).click()
  await page.locator('.ctx-menu button.item', { hasText: joe }).click()
  await expect.poll(async () => Math.round(((await seen(joe))?.[0] ?? 0) * 100)).toBe(65)
  expect((await seen(name))![0]).toBeCloseTo(box[0], 5)
  // the Cast beside the layers: both are in it, and an outline can be taken again
  await page.locator('.st-side .tabs2 button', { hasText: 'cast' }).click()
  await expect(page.getByTestId('who-is-in').locator('> div')).toHaveCount(2)
  await bar.getByLabel('let go of it').click()
  await expect(bar).toBeHidden()
  await page.getByLabel(`select ${name}`).click()
  await expect(bar).toContainText('Picked')
  // taking it out opens the settings for that and runs nothing
  const jobs = (await api<{ items: unknown[] }>('GET', '/jobs?limit=200')).items.length
  await contextChoose(page, page.locator('.st-stage canvas').first(), 'Take it out…')
  await expect(page.getByTestId('change-picture').locator('select').first()).toHaveValue('remove')
  expect((await api<{ items: unknown[] }>('GET', '/jobs?limit=200')).items.length).toBe(jobs)
})

test('proto05: a picture made with somebody’s name is drawn from their basis, and is marked when a basis picture goes', async ({ page }) => {
  const [a, b] = await studio(page, 2), name = `Bo${Date.now().toString(36)}`
  await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
  await barMenu(page, 'Cast', 'New character')
  await answer(page, name)
  await expect(page.locator('.st-member.active')).toContainText(name)
  await page.locator('.st-add-basis button').click()
  await page.locator('.ctx-menu button.item', { hasText: 'Add from the Sketches' }).click()
  for (const id of [a, b]) { await page.locator(`.st-offer button[data-id="${id}"]`).click(); await expect(page.locator(`.st-basis-row .st-part[data-id="${id}"]`)).toBeVisible() }
  await page.locator('.st-over button', { hasText: 'Make a picture with' }).click()
  await expect(page.locator('#st-words')).toBeFocused()
  await page.locator('#st-words').pressSequentially('waits at the window')
  await oneAtATime(page)
  await page.locator('.st-make button.primary').click()
  type J = { id: string; kind: string; status: string; recipe: { prompt_text?: string; refs?: { asset_id: string }[] }; result?: { asset_ids?: string[]; assets?: string[] } | null }
  const mine = async () => (await api<{ items: J[] }>('GET', '/jobs')).items.find((j) => j.kind === 't2i' && JSON.stringify(j.recipe).includes(name))
  await expect.poll(async () => (await mine())?.status, { timeout: 30_000 }).toBe('done')
  expect((await mine())!.recipe.refs!.map((r) => r.asset_id)).toEqual([a, b])
  await page.locator('.st-over .segmented button', { hasText: 'Sketches' }).click()
  const made = (await api<{ items: { asset: { id: string; prompt_text: string | null } }[] }>('GET', '/board/wall?limit=20')).items.find((i) => i.asset.prompt_text?.includes(name))!.asset.id
  await inSketches(page, made).click()                                                                       // this one, once it is on the wall
  await page.keyboard.press('k')
  await expect.poll(async () => (await castNow()).keyframes.flatMap((k) => k.who).map((w) => [w.how, w.older.length])).toEqual([['made', 0]])
  await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
  await expect(page.locator('.st-cast-part[aria-label="side by side"] .st-part')).toHaveCount(1)
  await page.locator(`.st-basis-row .st-part[data-id="${b}"]`).click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.st-part.older')).toContainText(`made with an older ${name}`)
  await expect(page.locator('.st-part.older')).toHaveAttribute('title', /no longer used/)
  await page.locator('.toast', { hasText: 'Out of the basis' }).locator('button', { hasText: 'Undo' }).click()
  await expect(page.locator('.st-part.older')).toHaveCount(0)
})

test('proto05: @ in the words names somebody of the cast; the bar shows which of their pictures go, leaves one out, and takes another version', async ({ page }) => {
  const [a, b, c] = await studio(page, 3), stamp = Date.now().toString(36), name = `Mara ${stamp}`
  const made = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'character' })
  const basis = (ids: string[]) => ids.map((asset_id, i) => ({ asset_id, shows: ['front', 'back'][i] ?? '', cut_from: null }))
  const setBasis = (v: string, ids: string[]) => api('PUT', `/cast/${made.id}/versions/${v}/basis`, { basis: basis(ids) })
  await setBasis(made.current, [a, b])
  const words = page.locator('#st-words'), list = page.locator('.st-names'), row = page.locator(`.st-with[data-member="${name}"]`)
  // typed: the list opens at the @, the arrow keys and Enter take the name
  await expect.poll(async () => (await castNow()).members.some((m) => m.name === name)).toBe(true)
  await words.click()
  await words.pressSequentially(`the shop, @mara ${stamp}`)
  await expect(list.locator('button')).toHaveText([new RegExp(name)])
  await words.press('Enter')
  await expect(words).toHaveValue(`the shop, @${name} `)
  await expect(list).toHaveCount(0)
  await expect(row.locator('.st-with-one.goes')).toHaveCount(2)
  // by the mouse alone: the @ button, then the name
  await words.fill('')
  await expect(row).toHaveCount(0)
  await page.locator('.st-prompt button[aria-label*="Somebody from the cast"]').click()
  await list.locator('button', { hasText: name }).click()
  await expect(words).toHaveValue(`@${name} `)
  // one picture left out
  await row.locator(`.st-with-one[data-id="${a}"]`).click()
  await expect(row.locator('.st-with-one.out')).toHaveAttribute('data-id', a)
  await words.pressSequentially('waits')
  await oneAtATime(page)
  type J = { id: string; kind: string; status: string; recipe: { prompt_text?: string; refs?: { asset_id: string }[]; mentions?: { version: string; without: string[] }[] } }
  const jobs = async () => (await api<{ items: J[] }>('GET', '/jobs')).items.filter((j) => j.kind === 't2i' && JSON.stringify(j.recipe).includes(name))
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await jobs()).map((j) => j.status), { timeout: 30_000 }).toEqual(['done'])
  expect((await jobs())[0].recipe).toMatchObject({ refs: [{ asset_id: b }], mentions: [{ version: made.current, without: [a] }] })
  // another version, from the name's own menu
  const v2 = (await api<{ current: string }>('POST', `/story/profiles/${made.id}/versions`, {})).current
  await api('PATCH', `/story/profiles/${made.id}`, { versions: [{ id: v2, label: 'soaked' }], current: made.current })
  await setBasis(v2, [c])
  await expect(row.locator('button').first()).toHaveAttribute('aria-haspopup', 'menu')
  await expect.poll(async () => (await castNow()).members.find((m) => m.name === name)!.versions.length).toBe(2)
  await expect(async () => { await page.keyboard.press('Escape'); await row.locator('button').first().click(); await expect(page.locator('.ctx-menu button.item', { hasText: 'soaked' })).toBeVisible({ timeout: 500 }) }).toPass()
  await page.locator('.ctx-menu button.item', { hasText: 'soaked' }).click()
  await expect(row.locator('.st-with-one')).toHaveCount(1)
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await jobs()).filter((j) => j.status === 'done').length, { timeout: 30_000 }).toBe(2)
  expect((await jobs())[0].recipe).toMatchObject({ refs: [{ asset_id: c }], mentions: [{ version: v2, without: [] }] })
  // more pictures than the card holds beside the model: the bar says so, and one click reads them smaller
  const many = [c]
  for (let i = 0; i < 7; i++) many.push(await freePicture(`many${i}`))
  await setBasis(v2, many)
  await expect(row.locator('.st-with-one')).toHaveCount(8)
  const heavy = page.locator('.st-heavy')
  await expect(heavy).toContainText('too many for the card')
  await expect(page.locator('.st-time')).toContainText('min')
  await heavy.locator('button', { hasText: 'read them at 768 px' }).click()
  await expect(heavy).toHaveCount(0)
  await page.locator('.st-model .st-first').click()                                                             // the way back to the model's own settings
  await expect(heavy).toContainText('too many for the card')
  await expect(page.locator('.st-model .st-first')).toHaveCount(0)
})

test('proto05: Info at the right says how a picture was made, the same on the Sketches, the board, in the Cast, in an open picture and in the large look; the words of somebody come back beside their clay', async ({ page }) => {
  const [a, b] = await studio(page, 2), tag = Date.now().toString(36), name = `Ada ${tag}`, side = page.locator('.st-side'), info = side.getByTestId('picture-info')
  const tab = (t: string) => side.locator('.tabs2 button', { hasText: new RegExp(`^${t}$`) }), row = (k: string) => info.locator(`[data-row="${k}"] dd`)
  const ada = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'character' })
  await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
  await page.locator('.st-member', { hasText: name }).click()
  // nobody has written about them: it says so, and beside their clay the words are one tab away
  await expect(side).toContainText(`Nothing is written about ${name} yet`)
  await expect(side.locator('.tabs2 button')).toHaveText(['words', 'info'])
  await tab('info').click(); await expect(side).toContainText('Click a picture to see how it was made')
  await page.locator('.st-over .segmented button', { hasText: 'Clay' }).click()
  await expect(side.locator('.tabs2 button')).toHaveText(['words', 'parts', 'info'])
  await expect(tab('parts')).toHaveAttribute('aria-selected', 'true')
  await tab('words').click()
  await side.locator('#st-m-look').fill(`a tall woman ${tag}`)
  await expect.poll(async () => (await castNow()).members.find((m) => m.id === ada.id)!.versions[0].appearance).toBe(`a tall woman ${tag}`)
  await tab('parts').click(); await expect(side.locator('#st-m-look')).toHaveCount(0)
  await tab('words').click(); await expect(side.locator('#st-m-look')).toHaveValue(`a tall woman ${tag}`)                 // they were gone for good before
  await page.locator('.st-over .segmented button', { hasText: 'Pictures' }).click()
  await expect(side.locator('.tabs2 button')).toHaveText(['words', 'info'])
  // a picture is made with their basis
  await page.locator('.st-add-basis button').click()
  await page.locator('.ctx-menu button.item', { hasText: 'Add from the Sketches' }).click()
  await page.locator(`.st-offer button[data-id="${a}"]`).click(); await expect(page.locator(`.st-basis-row .st-part[data-id="${a}"]`)).toBeVisible()
  await page.locator('.st-over button', { hasText: 'Make a picture with' }).click()
  await page.locator('#st-words').pressSequentially(`waits at the window ${tag}`)
  const typed = await page.locator('#st-words').inputValue()
  await oneAtATime(page); await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(tag)).filter((j) => j.status === 'done').length, { timeout: 60_000 }).toBe(1)
  type W = { asset: { id: string; prompt_text: string | null; seed: number; w: number; h: number } }
  const made = (await api<{ items: W[] }>('GET', '/board/wall?limit=20')).items.find((i) => i.asset.prompt_text?.includes(tag))!.asset
  // on the Sketches: its words, the seed, whose picture it was made from, and every setting in one fold
  await page.locator('.st-over .segmented button', { hasText: 'Sketches' }).click()
  await inSketches(page, made.id).click()
  await expect(info).toHaveAttribute('data-id', made.id)
  await expect(info.locator('section[aria-label="its words"]')).toContainText(typed)
  await expect(row('seed')).toHaveText(String(made.seed)); await expect(row('size')).toHaveText(`${made.w} × ${made.h}`); await expect(row('model')).not.toBeEmpty()
  await expect(info.locator('.info-rest dl')).toBeHidden(); await info.locator('.info-rest summary').click()
  await expect(row('steps')).toHaveText(/^\d+$/)
  const from = info.locator('section[aria-label="made from"] button')
  await expect(from).toHaveCount(1); await expect(from).toContainText(name)
  // to that picture and back; one that loom2 did not make says where it came from
  await from.click()
  await expect(info).toHaveAttribute('data-id', a); await expect(info.locator('.info-way')).toContainText('brought in')
  await side.locator('.st-info-back').click(); await expect(info).toHaveAttribute('data-id', made.id)
  await inSketches(page, b).click(); await expect(info).toHaveAttribute('data-id', b)
  // the same in the large look, on the board and in the open picture
  await inSketches(page, made.id).hover(); await inSketches(page, made.id).locator('.eye').first().click()
  const large = page.locator('.viewer').getByTestId('picture-info')
  await expect(large).toHaveAttribute('data-id', made.id); await expect(large).toContainText(typed)
  await page.locator('.viewer button[aria-label="close the picture"]').click()
  await page.locator('#st-words').fill('something else')                                                              // for More like this, at the end
  await inSketches(page, made.id).click(); await page.keyboard.press('k'); await expect(inSketches(page, made.id).locator('.st-number')).toBeVisible()
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').first().click()
  await tab('keyframe').click(); await expect(info).toHaveCount(0)
  await barMenu(page, 'View', 'How it was made'); await expect(tab('info')).toHaveAttribute('aria-selected', 'true')
  await expect(info).toHaveAttribute('data-id', made.id)
  await page.locator('.st-board .st-tile').first().dblclick()
  await expect.poll(() => editorTool(page), { timeout: 30_000 }).toMatchObject({ doc: true })
  await expect(info).toHaveAttribute('data-id', made.id)
  // More like this: the fields are as they were
  await info.locator('button', { hasText: 'More like this' }).click()
  await expect(page.locator('#st-words')).toHaveValue(typed)
})

test('proto05: every press of Make stays as a small picture beside the selector; a click fills the fields as they were, and it can be named, kept in front and taken off', async ({ page }) => {
  await studio(page, 1)
  const tag = Date.now().toString(36), one = `a lighthouse ${tag}`, two = `a lighthouse ${tag} in fog`, row = page.locator('.st-runs .st-run'), at = (words: string) => page.locator(`.st-runs .st-run[aria-label="${words}"]`), words = page.locator('#st-words')
  const kind = async (k: string) => page.locator(`.st-kinds button[data-kind="${k}"]`).click(), done = async (n: number) => expect.poll(async () => (await barJobs(tag)).filter((j) => j.status === 'done').length, { timeout: 60_000 }).toBe(n)
  await expect(page.locator('#st-part-count')).toHaveCount(0)                                                    // counting the people is a menu's now
  await words.fill(one); await page.locator('.st-model .stepper button[aria-label="fewer"]').click({ clickCount: 3 }); await page.locator('.st-model .stepper button[aria-label="more"]').click()
  await page.locator('.st-make button.primary').click(); await done(2)
  await expect(at(one)).toHaveCount(1); await expect(at(one)).toHaveAttribute('aria-pressed', 'true')             // two pictures, one run, and the fields are its own
  await expect(at(one)).toHaveAttribute('title', /2 pictures/)
  await words.fill(two); await expect(at(one)).toHaveAttribute('aria-pressed', 'false')
  await oneAtATime(page); await page.locator('.st-make button.primary').click(); await done(3)
  await expect(at(two)).toHaveAttribute('aria-pressed', 'true'); await expect(row.first()).toHaveAttribute('aria-label', two)      // the newest first
  // a click fills the fields; what was written and not made comes back with Undo
  await words.fill(`${two}, not made`); await at(one).click()
  await expect(words).toHaveValue(one); await expect(at(one)).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('.st-make button.primary')).toHaveText('Make 2')
  await page.locator('.toast', { hasText: 'as it was made' }).locator('button', { hasText: 'Undo' }).click(); await expect(words).toHaveValue(`${two}, not made`)
  // the same made again joins the run it equals, and that one is the newest now
  await at(one).click(); await expect(words).toHaveValue(one); await page.locator('.st-make button.primary').click(); await done(5)
  await expect(at(one)).toHaveCount(1); await expect(at(one)).toHaveAttribute('title', /4 pictures/); await expect(row.first()).toHaveAttribute('aria-label', one)
  // each kind has its own
  await kind('prop'); await expect(at(one)).toHaveCount(0); await kind('picture'); await expect(at(one)).toHaveCount(1)
  // named, in front, and off the row
  const act = async (words: string, entry: string) => { await at(words).click({ button: 'right' }); await page.locator('.ctx-menu .item', { hasText: entry }).click() }
  await act(two, 'Name it…'); await answer(page, `Fog ${tag}`); await expect(at(`Fog ${tag}`)).toHaveCount(1)
  await act(`Fog ${tag}`, 'Keep it in front'); await expect(row.first()).toHaveAttribute('aria-label', `Fog ${tag}`)
  await act(one, 'Take it off the row'); await expect(at(one)).toHaveCount(0)
  await page.locator('.st-runs-all').click()
  const sheet = page.getByTestId('run-sheet'); await expect(sheet.locator('.st-run-large', { hasText: `Fog ${tag}` })).toBeVisible()
  await sheet.locator('button', { hasText: 'taken off the row' }).click()
  await sheet.locator('.st-run-large', { hasText: one }).click({ button: 'right' }); await page.locator('.ctx-menu .item', { hasText: 'Put it back' }).click()
  await expect(at(one)).toHaveCount(1); await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0)
})

test('proto05: a place is told to the model by its picture and not by its name; the name, words of one’s own and the colours can be chosen', async ({ page }) => {
  const [a, b] = await studio(page, 2), tag = Date.now().toString(36), yard = `Yard${tag}`, tom = `Tom${tag}`
  const member = async (name: string, cls: string, picture: string, sheet = {}) => { const m = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls, ...sheet }); await api('PUT', `/cast/${m.id}/versions/${m.current}/basis`, { basis: [{ asset_id: picture, shows: '', cut_from: null }] }) }
  await member(yard, 'place', a); await member(tom, 'character', b, { colours: [{ hex: '#2F7192', object: 'coat' }] })
  const words = page.locator('#st-words'), sent = page.locator('.preview-box'), row = (name: string) => page.locator(`.st-with[data-member="${name}"]`)
  await expect(async () => { await words.fill(`@${tom} waits by the @${yard} , smoking`); await expect(row(yard)).toBeVisible({ timeout: 1500 }) }).toPass()
  await page.locator('#gen-sec-preview summary').click()
  await expect(sent).toContainText('waits by the place in image 2 , smoking'); await expect(sent).toContainText('Image 2 shows the place.')
  await expect(sent).not.toContainText(yard); await expect(sent).toContainText(`${tom}, steel blue coat`); await expect(sent).not.toContainText('#2F7192')
  await row(yard).locator('.st-told').click(); await page.locator('.ctx-menu .item', { hasText: yard }).click()
  await expect(sent).toContainText(`waits by the ${yard} , smoking`); await expect(row(yard).locator('.st-told')).toHaveText(`told as “${yard}”`)
  const told = async (name: string, entry: string) => { await row(name).locator('button').first().click(); await page.locator('.ctx-menu .item.sub', { hasText: 'What the model is told' }).hover(); await page.locator('.ctx-menu .ctx-menu button.item', { hasText: entry }).click() }
  await row(yard).locator('.st-seed').click()                                                                  // brought in from the disk: there is no seed to use
  await expect(page.locator('.toast', { hasText: 'has no seed to use' })).toBeVisible()
  await told(yard, 'Words of your own…')
  await answer(page, 'the back yard of the bakery'); await expect(sent).toContainText('waits by the back yard of the bakery , smoking')
  await told(tom, 'As codes')
  await expect(sent).toContainText('#2F7192 coat')
  await oneAtATime(page); await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(yard)).map((j) => j.status), { timeout: 60_000 }).toEqual(['done'])
  expect(((await barJobs(yard))[0].recipe as unknown as { mentions: { name: string; called: string | null; colours: string }[] }).mentions.map((m) => [m.name, m.called, m.colours])).toEqual([[tom, null, 'codes'], [yard, 'the back yard of the bakery', 'words']])
})

/** Somebody in two keyframes, said to be there by name only, with two versions: `v1` from the first picture, *red* from the other two. */
async function inTwo(page: import('@playwright/test').Page) {
  const [a, b, c, d] = await studio(page, 4), name = `Mara ${Date.now().toString(36)}`
  await api('POST', '/board/keep', { ids: [a, b], after: null, first: false, again: false })
  const made = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'character' })
  const basis = (v: string, ids: string[]) => api('PUT', `/cast/${made.id}/versions/${v}/basis`, { basis: ids.map((asset_id, i) => ({ asset_id, shows: ['front', 'back'][i] ?? '', cut_from: null })) })
  await basis(made.current, [c])
  const red = (await api<{ current: string }>('POST', `/story/profiles/${made.id}/versions`, {})).current
  await api('PATCH', `/story/profiles/${made.id}`, { versions: [{ id: red, label: 'red', appearance: 'a wiry woman in a red raincoat' }], current: made.current })
  await basis(red, [c, d])
  for (const id of [a, b]) await api('POST', `/cast/pictures/${id}/who`, { member: made.id, version: made.current, document_id: null })
  const kids = (await boardNow()).board.order
  return { a, b, c, d, name, id: made.id, v1: made.current, red, kids }
}
type JobNow = { id: string; kind: string; status: string; recipe: { model_id?: string; prompt_text?: string; seeds?: number[]; refs?: { asset_id: string }[]; mentions?: { profile_id: string; version: string; without: string[] }[] }; origin?: { surface?: string } }
const jobsOf = async (surface: string) => (await api<{ items: JobNow[] }>('GET', '/jobs?limit=200')).items.filter((j) => j.origin?.surface === surface)

test('proto05: somebody is found in the keyframes and made again in the picked ones; the new pictures stand beside the old and go onto the board only when they are used', async ({ page }) => {
  const { a, b, c, d, name, id, v1, red, kids } = await inTwo(page)
  await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
  await page.locator('.st-member', { hasText: name }).click()
  const side = page.locator('.st-cast-part[aria-label="side by side"]'), old = side.locator('.st-part[role="option"]'), fresh = side.locator('.st-part.new')
  const boxes = async () => (await castNow()).keyframes.map((k) => !!k.who.find((w) => w.member === id)?.box)
  // where they are is not known: looked for by words that find nobody, then by better ones
  await expect(side).toContainText('is not known yet in 2 keyframes')
  await side.locator('button', { hasText: 'Find them' }).click()
  const find = page.getByTestId('find-form'), words = find.locator('[data-field="words"] input')
  await expect(words).toHaveAttribute('placeholder', 'person')
  await words.fill('nobody'); await words.blur()
  await find.locator('button.primary', { hasText: 'Look in 2 keyframes' }).click()
  await expect(page.locator('.toast', { hasText: 'Not found in keyframes 1, 2' })).toBeVisible({ timeout: 30_000 })
  expect(await boxes()).toEqual([false, false])
  await words.fill('the woman'); await words.blur()
  await find.locator('button.primary', { hasText: 'Look in 2 keyframes' }).click()
  await expect.poll(boxes, { timeout: 30_000 }).toEqual([true, true])
  // made again: the settings open first, and nothing runs until their own button is pressed
  await old.nth(0).click()
  for (let i = 0; i < 3; i++) await old.nth(1).click({ modifiers: ['Control'] })                                   // in, out and in: Edge took Ctrl twice over a picture for its own
  await side.locator('button', { hasText: 'Redo in the picked keyframes' }).click()
  const form = page.getByTestId('redo-form'), sent = form.locator('.st-as-sent .st-words')
  await expect(sent).toContainText(name)
  await form.locator('#st-redo-version').selectOption({ label: 'red' })
  await expect(sent).toContainText('a wiry woman in a red raincoat')
  await expect(sent).toContainText('images 2 and 3')
  await form.locator(`.st-with-one[data-id="${c}"]`).click()                                                     // the first of the two stays out this time
  await expect(sent).toContainText('in image 2')
  const which = async (entry: string) => { await form.locator('button[aria-label="which of them go"]').click(); await page.locator('.ctx-menu .item', { hasText: entry }).click() }
  await which('All of them'); await expect(form.locator('.st-with-one.out')).toHaveCount(0)
  await which('from behind (1)'); await expect(form.locator('.st-with-one.out')).toHaveAttribute('data-id', c)          // 3c: the same, by the side it shows
  await expect(sent).toContainText('in image 2')
  await form.locator('#st-redo-sentence').fill('{who} in red, as in {pictures}.'); await form.locator('#st-redo-sentence').blur()
  await expect(sent).toHaveText(`${name} in red, as in image 2.`)
  expect(await jobsOf('cast-redo')).toEqual([])
  await form.locator('button.primary', { hasText: 'Redo in 2 keyframes' }).click()
  await expect(fresh).toHaveCount(2, { timeout: 60_000 })
  const jobs = await jobsOf('cast-redo')
  expect(jobs.map((j) => j.recipe.prompt_text)).toEqual(Array(2).fill(`${name} in red, as in image 2.`))
  expect(jobs[0].recipe.refs!.map((r) => r.asset_id)).toEqual([d])
  expect((await boardNow()).keyframes.map((k) => k.picture)).toEqual([a, b])                                       // the board has not changed
  // one is used, and taken back; one is not wanted; then all that are left
  await fresh.first().locator('button', { hasText: 'Use it' }).click()
  const shows = async (n: number) => (await boardNow()).keyframes.find((k) => k.id === kids[n])!.picture
  await expect.poll(() => shows(0)).not.toBe(a)
  await expect(fresh).toHaveCount(1)
  await expect.poll(async () => (await castNow()).keyframes[0].who.map((w) => [w.how, w.version])).toEqual([['redone', red]])
  await page.locator('.toast', { hasText: 'Keyframe 1 shows the new one' }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(() => shows(0)).toBe(a)
  await expect(fresh).toHaveCount(2)
  await fresh.nth(1).getByLabel('not this one for keyframe 2').click()
  await expect(fresh).toHaveCount(1)
  await page.getByTestId('new-ones').locator('button').click()
  await expect.poll(() => shows(0)).not.toBe(a)
  expect(await shows(1)).toBe(b)
  expect((await boardNow()).keyframes.find((k) => k.id === kids[1])!.sketches.length).toBe(1)                       // the one not wanted is still among its sketches
  // that is not them: the outline goes, they stay
  await old.nth(1).click()                                                                                        // it acts on what is picked: this one
  await contextSub(page, old.nth(1), 'Their outline', 'That is not them')
  await expect.poll(boxes).toEqual([true, false])
  expect((await castNow()).keyframes[1].who.map((w) => w.version)).toEqual([v1])
})

test('proto05: a picked one is made somebody of the cast on the open picture, noted when it is saved; and a name in the words of a change brings their basis along', async ({ page }) => {
  const { a, c, d, name, id, red } = await inTwo(page)
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').first().dblclick()
  await expect(page.locator('.st-stage canvas').first()).toBeVisible()
  const bar = page.getByTestId('pick-bar'), pick = async (x: number) => { await page.locator('.st-tools [data-tool="ai"]').click(); const b = await framingBox(page); await page.mouse.click(b.x + b.width * x, b.y + b.height * 0.5); await expect(bar).toContainText('Picked', { timeout: 30_000 }) }
  await pick(0.3)
  const before = (await jobsOf('ai')).length
  await bar.locator('button', { hasText: 'Make this one' }).click()
  await page.locator('.ctx-menu .item', { hasText: name }).hover()
  await page.locator('.ctx-menu button.item', { hasText: 'red' }).click()
  const form = page.getByTestId('redo-form')
  await expect(form).toContainText('it comes as a layer')
  await expect(form.locator('#st-redo-version')).toHaveValue(red)
  await expect(form.locator('.st-as-sent .st-words')).toContainText('images 2 and 3')
  expect((await jobsOf('ai')).length).toBe(before)
  await form.locator('button.primary', { hasText: `Make this ${name}` }).click()
  await expect.poll(async () => (await jobsOf('ai')).filter((j) => j.kind === 'inpaint' && j.status === 'done').length, { timeout: 60_000 }).toBeGreaterThan(0)
  await page.locator('.st-side .tabs2 button', { hasText: 'layers' }).click()
  await expect(page.locator('.st-layers .layer-row')).toHaveCount(3)                                              // the group, its layer, and the picture
  await page.locator('.st-canvas .st-over button.primary').click()
  await expect.poll(async () => (await castNow()).keyframes[0].who.map((w) => [w.member, w.how, w.version, !!w.box]), { timeout: 30_000 }).toEqual([[id, 'redone', red, true]])
  expect((await castNow()).keyframes[0].picture).not.toBe(a)
  // a name in the words of Change it: the list, the pictures that go, and one left out
  await pick(0.75)
  await bar.locator('button', { hasText: 'Change it' }).click()
  const words = page.locator('#st-change-words'), row = page.getByTestId('change-picture').locator(`.st-with[data-member="${name}"]`)
  await words.fill(''); await words.pressSequentially('@mara')
  await page.locator('.st-names button', { hasText: name }).click()
  await expect(words).toHaveValue(`@${name} `)
  await words.pressSequentially('leans in')
  await expect(row.locator('.st-with-one.goes')).toHaveAttribute('data-id', c)
  await expect(page.locator('#st-words')).toHaveCount(0)                                                          // the making bar's words are another thing
  const ran = (await jobsOf('ai')).length
  await page.getByTestId('change-picture').locator('button', { hasText: /▶ Inpaint/ }).click()                       // the button at the foot, not the row of kinds
  await expect.poll(async () => (await jobsOf('ai')).length).toBeGreaterThan(ran)
  const job = (await jobsOf('ai')).find((j) => j.recipe.prompt_text === `@${name} leans in`)!
  expect(job.recipe.refs!.map((r) => r.asset_id)).toEqual([c])
  expect(job.recipe.mentions).toMatchObject([{ profile_id: id }])
  expect(d).not.toBe(c)
})

/** The recipe of a picture made in the bar, as the clay and the count are read from it. */
type ClayRecipe = { clay: { way: string; asset_id: string | null; strength: number; sentence: string | null; taken: { stage_id?: string | null; member?: string | null; view?: { turn: number } | null }; who: { profile_id: string; turned: string }[] } | null; count_after: { words: string } | null; refs: { asset_id: string }[]; prompt_text: string }
const barJobs = async (word: string) => (await api<{ items: { id: string; kind: string; status: string; recipe: ClayRecipe }[] }>('GET', '/jobs?limit=200')).items.filter((j) => j.kind === 't2i' && JSON.stringify(j.recipe).includes(word))

test('proto05: an arrangement in the clay stands behind the next picture: who is in it and how they are turned is said, one click names them, and the very clay comes back with More like this', async ({ page }) => {
  const [a, b, c] = await studio(page, 3), tag = Date.now().toString(36), mara = `Mara ${tag}`, tom = `Tom ${tag}`
  const member = async (name: string, ids: string[]) => {
    const m = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'character' })
    await api('PUT', `/cast/${m.id}/versions/${m.current}/basis`, { basis: ids.map((asset_id, i) => ({ asset_id, shows: ['front', 'back'][i], cut_from: null })) })
    return m.id
  }
  const [mid, tid] = [await member(mara, [a, b]), await member(tom, [c])]
  const figure = (id: string, name: string, x: number, yaw: number, profile_id: string) => ({ id, kind: 'mannequin', name, preset: 'adult', profile_id, version: null, body: null, transform: { pos: [x, 0, 0], rot: [0, yaw, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {} }, colour_id: 1 })
  const st = await api<{ id: string } & Record<string, unknown>>('POST', '/stages', { name: `Shop ${tag}` })
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [figure('fig_m', mara, 0.8, 180, mid), figure('fig_t', tom, -0.8, 0, tid)],
    cameras: [{ id: 'cam_1', name: 'Wide', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }, { id: 'cam_2', name: 'High', pos: [0, 4, 4], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }], active_camera: 'cam_1' })
  await expect.poll(async () => (await castNow()).members.filter((m) => m.name.endsWith(tag)).length).toBe(2)
  const words = page.locator('#st-words'), form = page.getByTestId('clay-form'), who = page.getByTestId('clay-who'), tile = page.locator('.st-ref.clay'), sent = form.locator('.st-as-sent .st-words')
  await words.fill('A quiet shop.')
  await (await unfold(page, 'clay')).locator('button', { hasText: 'Put clay behind it' }).click()
  await expect(form).toBeVisible()
  await expect(tile).toHaveCount(0)                                                                                // nothing is put behind it unasked
  await form.locator('#st-clay-which').selectOption({ label: `Shop ${tag}` })
  await expect(who).toHaveText(`${tom} · ${mara}, from behind`, { timeout: 30_000 })
  await expect(tile.locator('img')).toBeVisible()
  await expect(form.locator('img.st-clay-pic')).toBeVisible()
  // the words do not name them yet; and her face is not in this picture
  await form.locator('button', { hasText: `Name ${tom}` }).click()
  await form.locator('button', { hasText: `Name ${mara}` }).click()
  await expect(words).toHaveValue(`A quiet shop. @${tom} @${mara} `)
  await expect(form.locator('button', { hasText: 'Name ' })).toHaveCount(0)
  await form.locator(`button[aria-label="leave ${mara}’s other sides out"]`).click()
  await expect(page.locator(`.st-with[data-member="${mara}"] .st-with-one.out`)).toHaveAttribute('data-id', a)
  await form.locator('button', { hasText: 'Take it along' }).click()
  await expect(page.locator(`.st-with[data-member="${mara}"] .st-with-one.goes`)).toHaveCount(2)
  await form.locator(`button[aria-label="leave ${mara}’s other sides out"]`).click()
  await expect(form.locator('.st-away')).toHaveCount(1)                                                            // the other one faces the camera, and his one picture shows him so
  await expect(form).not.toContainText('none shows this one')
  await expect(sent).toContainText('image 1')
  await expect(sent).not.toContainText(tag)                                                                       // the words name them already; named twice is drawn twice
  await page.screenshot({ path: 'node_modules/.e2e/w2f-clay-form.png' })
  const sentence = form.locator('#st-clay-sentence')
  await sentence.fill('Image 1 is the layout, with {who}.'); await sentence.blur()
  await expect(sent).toContainText(new RegExp(`with ${tom}.*${mara}`))                                            // from left to right, for whoever wants it
  await form.locator('button', { hasText: 'back to the default' }).click()
  await expect(sent).not.toContainText(tag)
  await oneAtATime(page)
  expect(await barJobs(tag)).toEqual([])                                                                          // nothing has run for all this
  await page.locator('.st-make button.primary').click()
  await expect(page.locator('.toast', { hasText: 'being made' })).toHaveText('The picture is being made')
  await expect.poll(async () => (await barJobs(tag)).map((j) => j.status), { timeout: 60_000 }).toEqual(['done'])
  const first = (await barJobs(tag))[0].recipe
  expect(first.clay).toMatchObject({ way: 'guide', taken: { stage_id: st.id }, who: [{ profile_id: tid }, { profile_id: mid, turned: 'behind' }] })
  expect(first.clay!.asset_id).toMatch(/^ast_clay/)
  expect(first.refs.map((r) => r.asset_id)).toEqual([first.clay!.asset_id, c, b])                                  // image 1 is the clay
  // the clay is not one more sketch
  const pics = (await boardNow()).sketches ?? []
  expect(JSON.stringify(pics)).not.toContain(first.clay!.asset_id)
  await expect(page.locator(`.st-sketch[data-id="${first.clay!.asset_id}"]`)).toHaveCount(0)
  // painted over instead, from the other camera, with a sentence of one's own
  await form.locator('#st-clay-camera').selectOption({ label: 'High' })
  const say = form.locator('label.chk', { hasText: 'what each basis picture shows' }).locator('input')
  await expect(say).toBeChecked()
  await form.locator('.segmented button', { hasText: 'aint' }).click()
  await expect(say).not.toBeChecked()                                                                              // as this way needs it, until it is set
  await expect(form.locator('#st-clay-strength')).toHaveValue('0.85')
  await form.locator('#st-clay-strength').fill('0.7')
  await form.locator('#st-clay-sentence').fill('Paint over it.'); await form.locator('#st-clay-sentence').blur()
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(tag)).filter((j) => j.status === 'done').length, { timeout: 60_000 }).toBe(2)
  const second = (await barJobs(tag))[0].recipe
  expect(second.clay).toMatchObject({ way: 'over', strength: 0.7, sentence: 'Paint over it.' })
  expect(second.clay!.asset_id).not.toBe(first.clay!.asset_id)
  // without it; then an earlier picture's clay, the very same, until it is drawn again
  await tile.locator('button[aria-label="take the clay away"]').click()
  await expect(tile).toHaveCount(0)
  const made = (await api<{ items: { id: string; job_id?: string | null }[] }>('GET', '/assets?limit=20')).items
  const of = (await api<{ result: { asset_ids: string[] } }>('GET', `/jobs/${(await barJobs(tag))[1].id}`)).result.asset_ids[0]
  expect(made.map((x) => x.id)).toContain(of)
  await contextChoose(page, page.locator(`.st-sketch[data-id="${of}"]`), 'More like this')
  await expect(form).toContainText('The very picture the earlier one was made with')
  await expect(who).toHaveText(`${tom} · ${mara}, from behind`)
  await form.locator('button', { hasText: 'Draw it again' }).click()
  await expect(form.locator('#st-clay-camera')).toHaveValue('cam_1')
  await form.locator('button', { hasText: 'Make it without the clay' }).click()
  await expect(tile).toHaveCount(0)
})

/** Kept on the board, and the first of them open. */
async function keptAndOpen(page: import('@playwright/test').Page, ids: string[]): Promise<string[]> {
  for (const id of ids) { await inSketches(page, id).click(); await page.keyboard.press('k'); await expect(inSketches(page, id).locator('.st-number')).toBeVisible() }
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').first().dblclick()
  await expect(page.locator('.st-over b', { hasText: 'Keyframe 1' })).toBeVisible()
  return (await boardNow()).board.order
}
type ArrangementNow = { id: string; purpose: string; size: { w: number; h: number }; active_camera: string; objects: { id: string; kind: string; name: string; profile_id: string | null; transform: { pos: number[]; rot: number[] } }[]; cameras: { id: string; pos: number[]; target: number[]; focal_mm: number }[] }
const clayOf = async (kid: string): Promise<ArrangementNow | null> => { const id = (await boardNow()).keyframes.find((k) => k.id === kid)?.arrangement; return id ? api<ArrangementNow>('GET', `/stages/${id}`) : null }
const sideOf = (page: import('@playwright/test').Page, side: 'Picture' | 'Clay' | 'Both') => page.locator('.st-side-switch button', { hasText: side }).click()

test('proto05: a keyframe gets a clay of its own: begun empty, things added and moved, its camera moved with the mouse, laid under the picture, copied to another keyframe and taken away', async ({ page }) => {
  const [k1, k2] = await keptAndOpen(page, await studio(page, 2)), ways = page.getByTestId('clay-ways'), view = page.locator('.st-clay .stage-host'), scenes = (await api<{ items: unknown[] }>('GET', '/stages')).items.length
  await sideOf(page, 'Clay')
  await expect(ways).toBeVisible({ timeout: 30_000 })
  await expect(ways.locator('.st-begin-way')).toHaveCount(6)                                                             // all at once, and what is missing said where one is not possible
  await expect(ways.locator('.st-begin-way[data-way="people"]')).toContainText('nobody of the cast is in it yet')
  expect(await clayOf(k1)).toBeNull()                                                                              // made only when it is asked for
  await page.screenshot({ path: 'node_modules/.e2e/w3a-ways.png' })
  await ways.locator('.st-begin-way[data-way="empty"] button.primary').click()
  await expect(view).toBeVisible({ timeout: 30_000 })
  expect(await clayOf(k1)).toMatchObject({ purpose: 'keyframe', objects: [], cameras: [{ focal_mm: 35 }] })
  expect((await api<{ items: unknown[] }>('GET', '/stages')).items.length).toBe(scenes)                             // not one of today's Clay's
  // something stands in it, picked, moved by its number, hidden and shown in the list
  const add = page.getByTestId('clay-add'), tabs = page.locator('.st-side .tabs2 button')
  await add.locator('button[data-source="blocks"]').click()
  await add.locator('.preset-icon[data-id="block"]').click()
  await expect.poll(async () => (await clayOf(k1))?.objects.length).toBe(1)
  await tabs.filter({ hasText: 'picked' }).click()
  const x = page.locator('.st-clay-props input[aria-label="position x"]')
  await x.fill('1.25'); await x.press('Enter')
  await expect.poll(async () => (await clayOf(k1))?.objects[0].transform.pos[0]).toBe(1.25)
  await expect(page.locator('.st-clay-props')).not.toContainText(/view layer|World|final/)
  await tabs.filter({ hasText: 'in it' }).click()
  await expect(page.getByTestId('clay-in-it').locator('.st-in-row').first()).toContainText('block')
  await expect(page.locator('.timeline, .cam-pill, .mode-pill')).toHaveCount(0)
  // the camera in hand: a drag goes around, the wheel closer; without it a drag leaves the camera alone
  const cam = async () => (await clayOf(k1))!.cameras[0], was = await cam(), box = (await view.boundingBox())!, mid = [box.x + box.width / 2, box.y + box.height / 2]
  await page.locator('.st-clay-row button[aria-label*="Move the camera"]').click()
  await page.mouse.move(mid[0], mid[1] - 60); await page.mouse.down(); await page.mouse.move(mid[0] + 120, mid[1] - 40, { steps: 8 }); await page.mouse.up()
  await expect.poll(async () => (await cam()).pos[0]).toBeLessThan(was.pos[0] - 0.3)
  expect((await cam()).target).toEqual(was.target)
  const far = (c: { pos: number[]; target: number[] }) => Math.hypot(...c.pos.map((v, i) => v - c.target[i])), before = far(await cam())
  await page.mouse.wheel(0, -120); await page.mouse.wheel(0, -120)
  await expect.poll(async () => far(await cam())).toBeLessThan(before * 0.9)
  await page.locator('.st-clay-row button[aria-label*="Move the camera"]').click()
  await page.keyboard.press('Control+z')                                                                            // the clay's own undo, one step a move
  await expect.poll(async () => far(await cam())).toBeCloseTo(before, 1)
  // the picture over it, exactly on what the camera sees; looking freely leaves it
  await sideOf(page, 'Both')
  const laid = page.getByTestId('picture-over-clay')
  await expect(laid).toBeVisible()
  const [a, b] = [(await laid.boundingBox())!, (await page.locator('.frame-guides').boundingBox())!]
  expect(Math.abs(a.x - b.x) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height)).toBeLessThan(3)
  await page.locator('.st-clay-row input[type="range"]').fill('0.3')
  await expect(laid).toHaveCSS('opacity', '0.3')
  await page.screenshot({ path: 'node_modules/.e2e/w3a-both.png' })
  await page.locator('.st-clay-row button', { hasText: 'Freely' }).click()
  await expect(laid).toHaveCount(0)
  await expect(page.locator('.st-side-switch button.active')).toHaveText('Clay')
  // the menu names its tools; the right-click has at most ten entries
  await page.locator('.st-menus button', { hasText: /^Clay$/ }).click()
  await expect(page.locator('.ctx-menu .item', { hasText: 'What is picked' }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByTestId('clay-in-it').locator('.st-in-row').first().click({ button: 'right' })
  await expect(page.locator('.ctx-menu')).toContainText('Duplicate')
  expect(await page.locator('.ctx-menu').first().locator('> .item, > .sub').count()).toBeLessThanOrEqual(10)
  await page.keyboard.press('Escape')
  // the next keyframe has none: a copy of this one, and changing the copy leaves this one alone
  await page.locator('.st-over button[aria-label*="Next picture"]').click()
  await expect(ways).toBeVisible()
  await ways.locator('.st-begin-way[data-way="keyframe"] button.primary', { hasText: 'Copy keyframe 1' }).click()
  await expect(view).toBeVisible({ timeout: 30_000 })
  const [one, two] = [(await clayOf(k1))!, (await clayOf(k2))!]
  expect(two.id).not.toBe(one.id)
  expect(two.objects.map((o) => o.transform.pos)).toEqual(one.objects.map((o) => o.transform.pos))
  await page.getByTestId('clay-in-it').locator('.st-in-row').first().click()
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await clayOf(k2))!.objects.length).toBe(0)
  expect((await clayOf(k1))!.objects.length).toBe(1)
  // taken away, and brought back as it was
  await page.locator('.st-clay-row button[aria-label*="Take its clay away"]').click()
  await expect(ways).toBeVisible()
  await expect.poll(() => clayOf(k2)).toBeNull()                                                                         // shown at once, written after
  await page.locator('.toast', { hasText: 'is taken away' }).locator('button', { hasText: 'Undo' }).click()
  await expect(view).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => (await clayOf(k2))?.id).toBe(two.id)
  // back on the picture its tools are the picture's again
  await sideOf(page, 'Picture')
  await expect(page.locator('.st-tools .tool').first()).toBeVisible()
  await expect(view).toHaveCount(0)
})

test('proto05: a keyframe’s clay begins with who is in the picture, where they stand in it, or from an arrangement of today’s Clay, and goes behind the next picture', async ({ page }) => {
  const [a] = await studio(page, 1), tag = Date.now().toString(36), mara = `Mara ${tag}`
  const member = async (name: string) => { const m = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'character' }); await api('POST', `/cast/pictures/${a}/who`, { member: m.id, version: m.current, document_id: null }); return m.id }
  const mid = await member(mara), figure = (id: string, name: string, x: number, profile_id: string | null) => ({ id, kind: 'mannequin', name, preset: 'adult', profile_id, version: null, body: null, transform: { pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {} }, colour_id: 1 })
  const st = await api<{ id: string } & Record<string, unknown>>('POST', '/stages', { name: `Quay ${tag}` })
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [figure('fig_m', mara, 0, mid), figure('fig_o', 'Passer-by', 1.5, null)], cameras: [{ id: 'cam_1', name: 'Wide', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 50, sensor_mm: 36 }], active_camera: 'cam_1',
    keyframes: { camera: {}, objects: { fig_m: [0, 20].map((frame) => ({ frame, ease: 'linear', transform: { pos: [frame / 10, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] } })) } } })
  const [k] = await keptAndOpen(page, [a]), ways = page.getByTestId('clay-ways'), people = ways.locator('.st-begin-way[data-way="people"]'), view = page.locator('.st-clay .stage-host')
  await sideOf(page, 'Clay')
  await expect(people).toContainText('those have to be found first', { timeout: 30_000 })
  // looked for in the Cast, one click from here, and back
  await people.locator('button', { hasText: 'Find them' }).click()
  const find = page.getByTestId('find-form'), words = find.locator('[data-field="words"] input')
  await words.fill('the woman'); await words.blur()
  await find.locator('button.primary', { hasText: 'Look in' }).click()
  await expect.poll(async () => !!(await castNow()).keyframes[0].who.find((w) => w.member === mid)?.box, { timeout: 30_000 }).toBe(true)
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').first().dblclick()
  await sideOf(page, 'Clay')
  await expect(people).toContainText(mara, { timeout: 30_000 })
  await people.locator('#st-way-lens').fill('50')
  await page.screenshot({ path: 'node_modules/.e2e/w3a-people.png' })
  await people.locator('button.primary').click()
  await expect(view).toBeVisible({ timeout: 30_000 })
  const first = (await clayOf(k))!
  expect(first.objects).toMatchObject([{ kind: 'mannequin', name: mara, profile_id: mid }])
  expect(first.cameras[0].focal_mm).toBe(50)
  // again, from today's Clay at the moment she is on her way; the first one is an Undo away
  await page.locator('.st-clay-row button[aria-label*="Begin again"]').click()
  const today = ways.locator('.st-begin-way[data-way="scene"]')
  await today.locator('select[aria-label="which arrangement"]').selectOption({ label: `Quay ${tag}` })
  await today.locator('#st-way-at').fill('10')
  await today.locator('button.primary').click()
  await expect.poll(async () => (await clayOf(k))?.objects.map((o) => [o.name, +o.transform.pos[0].toFixed(2)])).toEqual([[mara, 1], ['Passer-by', 1.5]])
  await page.locator('.toast', { hasText: 'has another clay' }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(async () => (await clayOf(k))?.id).toBe(first.id)
  await expect(view).toBeVisible({ timeout: 30_000 })
  // behind the next picture in one click: the form with its settings opens, nothing runs, and a change in the clay shows there
  await page.locator('.st-side .tabs2 button', { hasText: 'in it' }).click()
  await page.getByTestId('clay-in-it').locator('.st-in-row').first().click()
  await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
  const form = page.getByTestId('clay-form'), who = page.getByTestId('clay-who')
  await expect(form.locator('#st-clay-which')).toHaveValue(`a:${first.id}`)
  await expect(form.locator('#st-clay-which option:checked')).toHaveText('Keyframe 1')
  await expect(who).toHaveText(mara, { timeout: 30_000 })
  expect(await barJobs(tag)).toEqual([])
  await page.locator('.st-clay').screenshot({ path: 'node_modules/.e2e/w3a-clay.png' })
  await page.locator('#st-words').fill('On the quay.')
  await form.locator('button', { hasText: `Name ${mara}` }).click()
  await oneAtATime(page)
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(tag)).map((j) => j.status), { timeout: 60_000 }).toEqual(['done'])
  expect((await barJobs(tag))[0].recipe.clay).toMatchObject({ way: 'guide', taken: { stage_id: first.id }, who: [{ profile_id: mid }] })
  await expect.poll(async () => (await boardNow()).keyframes[0].sketches.length).toBe(1)                            // the new picture is one more of its sketches
  expect((await boardNow()).keyframes[0].picture).toBe(a)
})

test('proto05: drawn over its own clay, a keyframe has its words again in one click, and somebody seen from the side takes only the basis pictures that fit, one of them from their own clay', async ({ page }) => {
  const [a] = await studio(page, 1), tag = Date.now().toString(36), mara = `Mara ${tag}`, words = page.locator('#st-words')
  const m = await api<{ id: string; current: string }>('POST', '/story/profiles', { name: mara, cls: 'character' })
  const thing = await api<{ id: string; current: string }>('POST', '/story/profiles', { name: `Doll ${tag}`, cls: 'prop' })               // a 3D model, for her to wear
  const { versions } = await api<{ versions: { model_asset_id: string }[] }>('POST', `/story/profiles/${thing.id}/versions/${thing.current}/model/import`, { path: `${process.cwd().replace(/\\/g, '/')}/../orchestrator/tests/fixtures/motion/test_rig.glb` })
  await api('PUT', `/story/profiles/${m.id}/versions/${m.current}/shell`, { asset_id: versions[0].model_asset_id })
  await api('PUT', `/cast/${m.id}/versions/${m.current}/basis`, { basis: [{ asset_id: a, shows: 'front', cut_from: null }] })
  const st = await api<{ id: string } & Record<string, unknown>>('POST', '/stages', { name: `Quay ${tag}` })
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [{ id: 'fig_m', kind: 'mannequin', name: mara, preset: 'adult', profile_id: m.id, version: null, body: null, transform: { pos: [0, 0, 0], rot: [0, 90, 0], scale: [1, 1, 1] }, pose: { preset: null, joints: {} }, visible: true, locked: false }],
    cameras: [{ id: 'cam_1', name: 'Wide', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 50, sensor_mm: 36 }], active_camera: 'cam_1' })
  await expect.poll(async () => (await castNow()).members.find((x) => x.id === m.id)?.versions[0].basis.length).toBe(1)
  // a picture made from words, kept, with a clay in which she stands sideways
  const text = `On the quay @${mara} waits.`
  await words.fill(text); await oneAtATime(page)
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(tag)).map((j) => j.status), { timeout: 60_000 }).toEqual(['done'])
  const made = (await api<{ result: { asset_ids: string[] } }>('GET', `/jobs/${(await barJobs(tag))[0].id}`)).result.asset_ids[0]
  await expect(inSketches(page, made)).toBeVisible()
  await keptAndOpen(page, [made])
  await sideOf(page, 'Clay')
  const today = page.getByTestId('clay-ways').locator('.st-begin-way[data-way="scene"]')
  await today.locator('select[aria-label="which arrangement"]').selectOption({ label: `Quay ${tag}` })
  await today.locator('button.primary').click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 })
  await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
  await words.fill('Something else.')
  const form = page.getByTestId('clay-form'), row = page.locator(`.st-with[data-member="${mara}"]`), basisOf = async () => (await castNow()).members.find((x) => x.id === m.id)!.versions[0].basis.map((b) => [b.asset_id, b.shows])
  await expect(page.getByTestId('clay-who')).toHaveText(`${mara}, from the side`, { timeout: 30_000 })
  await form.locator('button', { hasText: 'words and model again' }).click()
  await expect(words).toHaveValue(text)
  await expect(page.getByTestId('clay-who')).toHaveText(`${mara}, from the side`)                                 // the clay is still behind it
  // nobody has a picture of her from the side: her clay has
  await expect(form).toContainText(`${mara} is seen from the side: one basis picture shows another side, none shows this one.`)
  await form.locator('button', { hasText: 'Take one from the clay' }).click()
  await expect.poll(async () => (await basisOf()).map((b) => b[1]), { timeout: 30_000 }).toEqual(['front', 'side'])
  await page.locator('.toast', { hasText: 'One more basis picture' }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(async () => (await basisOf()).length).toBe(1)
  await form.locator('button', { hasText: 'Take one from the clay' }).click()
  await expect.poll(async () => (await basisOf()).map((b) => b[1]), { timeout: 30_000 }).toEqual(['front', 'side'])
  const side = (await basisOf())[1][0], taken = await api<{ lineage_kind: string; params: { taken: { member: string; view: { turn: number } } } }>('GET', `/assets/${side}`)
  expect(taken).toMatchObject({ lineage_kind: 'clay-view', params: { taken: { member: m.id } } }); expect(Math.abs(Math.abs(taken.params.taken.view.turn) - 90)).toBeLessThan(6)
  await expect(form).not.toContainText('none shows this one')
  await form.locator(`button[aria-label="leave ${mara}’s other sides out"]`).click()
  await expect(row.locator('.st-with-one.out')).toHaveAttribute('data-id', a); await expect(row.locator('.st-with-one.goes')).toHaveAttribute('data-id', side)
  await page.screenshot({ path: 'node_modules/.e2e/w3c-side.png' })
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(tag)).filter((j) => j.status === 'done').length, { timeout: 60_000 }).toBe(2)
  const r = (await barJobs(tag))[0].recipe
  expect(r.refs.map((x) => x.asset_id)).toEqual([r.clay!.asset_id, side])
  // the same without any clay, from the name's own menu
  const only = async (from: string) => { await row.locator('button').first().click(); await page.locator('.ctx-menu .item.sub', { hasText: 'Only those that show them' }).hover(); await page.locator('.ctx-menu button.item', { hasText: from }).click() }
  await form.locator('button', { hasText: 'Make it without the clay' }).click()
  await only('from the front (1)')
  await expect(row.locator('.st-with-one.goes')).toHaveAttribute('data-id', a); await expect(row.locator('.st-with-one.out')).toHaveAttribute('data-id', side)
  await row.locator('button').first().click(); await page.locator('.ctx-menu .item', { hasText: 'Take all their pictures along' }).click()
  await expect(row.locator('.st-with-one.goes')).toHaveCount(2)
})

test('proto05: a keyframe’s clay begins with everybody in their pose, read from the picture: who they are and the camera can be said, and a pose is taken for somebody else', async ({ page }) => {
  const [a] = await studio(page, 1), tag = Date.now().toString(36), mara = `Mara ${tag}`
  const mid = (await api<{ id: string }>('POST', '/story/profiles', { name: mara, cls: 'character' })).id
  const [k] = await keptAndOpen(page, [a]), way = page.getByTestId('clay-ways').locator('.st-begin-way[data-way="read"]'), view = page.locator('.st-clay .stage-host')
  const reads = async () => (await api<{ items: { status: string; recipe: { kind: string; picture?: string; lens_mm?: number } }[] }>('GET', '/jobs?limit=200')).items.filter((j) => j.recipe.kind === 'read_people' && j.recipe.picture === a)
  await sideOf(page, 'Clay')
  // every setting beside its button, folded; nothing is read before it is asked for
  await expect(way.locator('button', { hasText: 'Read it ▶' })).toBeVisible({ timeout: 30_000 })
  await expect(way.getByTestId('read-settings')).toBeHidden()
  await way.locator('summary', { hasText: 'How it is read' }).click()
  await expect(way.getByTestId('read-settings')).toBeVisible()
  const lens = way.locator('[data-field="lens_mm"] input').last()
  await lens.fill('28'); await lens.blur()
  expect(await reads()).toEqual([])
  await way.locator('button', { hasText: 'Read it ▶' }).click()
  // two people, numbered in the picture, and a face on a portrait that is left out until it is asked for
  await expect(way.getByTestId('read-picture').locator('b')).toHaveText(['1', '2'], { timeout: 60_000 })
  expect((await reads()).map((j) => [j.status, j.recipe.lens_mm])).toEqual([['done', 28]])
  await way.locator('button', { hasText: 'One more, very small' }).click()
  await expect(way.locator('[data-person]')).toHaveCount(3)
  await expect(way.locator('[data-person="2"] select')).toHaveValue('out')
  await way.locator('[data-person="0"] select').selectOption({ label: mara })
  await expect(way.locator('#st-read-tilt')).toHaveAttribute('placeholder', /\d/)
  await way.locator('#st-read-high').fill('1.8')
  await way.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'node_modules/.e2e/w3b-read.png' })
  await way.locator('button.primary', { hasText: 'Begin like this' }).click()
  await expect(view).toBeVisible({ timeout: 30_000 })
  const made = (await clayOf(k))!, [first, other] = made.objects as unknown as { id: string; pose: { joints: Record<string, number[]> }; transform: { pos: number[]; rot: number[] } }[]
  expect(made.objects).toMatchObject([{ kind: 'mannequin', name: mara, profile_id: mid }, { kind: 'mannequin', name: 'Person 2' }])
  expect(made.cameras[0]).toMatchObject({ focal_mm: 28, pos: [0, 1.8, expect.any(Number)] })
  expect(Object.keys(first.pose.joints).length).toBeGreaterThan(5)
  expect(first.transform.pos[0]).toBeGreaterThan(other.transform.pos[0])                                            // she is the one on the right
  // the pose of one for the other, in the view it stands in; the way they face stays
  await page.locator('.st-side .tabs2 button', { hasText: 'in it' }).click()
  await page.getByTestId('clay-in-it').locator('.st-in-row', { hasText: 'Person 2' }).click()
  await page.locator('.st-side .tabs2 button', { hasText: 'picked' }).click()
  await page.locator('.st-clay-props button', { hasText: 'Pose from the picture' }).click()
  await page.locator('.ctx-menu .item', { hasText: '1 · somebody' }).click()
  const now = async () => ((await clayOf(k))!.objects as unknown as (typeof first)[])[1]
  await expect.poll(async () => (await now()).pose.joints.r_shoulder).toEqual(first.pose.joints.r_shoulder)
  expect((await now()).transform.rot).toEqual(other.transform.rot)
  // it was read once: beginning again has it, and nothing of it lies in the Bin
  await page.locator('.st-clay-row button[aria-label*="Begin again"]').click()
  await expect(way.getByTestId('read-picture').locator('b')).toHaveCount(2)
  expect((await reads()).length).toBe(1)
})

test('proto05: somebody’s own clay is turned with the mouse and the buttons, goes into their basis as a side of them, and stands behind a new picture', async ({ page }) => {
  await studio(page, 1)
  const tag = Date.now().toString(36), name = `Lamp ${tag}`
  const lamp = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'prop' })
  const glb = `${process.cwd().replace(/\\/g, '/')}/../orchestrator/tests/fixtures/motion/test_rig.glb`
  await api('POST', `/story/profiles/${lamp.id}/versions/${lamp.current}/model/import`, { path: glb })
  const basisOf = async () => (await castNow()).members.find((m) => m.id === lamp.id)?.versions[0].basis ?? []
  await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
  await page.locator('.st-member', { hasText: name }).click()
  const part = page.locator('.st-cast-part[aria-label="clay"]'), clay = part.locator('.st-around')
  await part.locator('button', { hasText: 'Show' }).click()
  await expect(clay).toHaveAttribute('data-state', 'there', { timeout: 30_000 })
  // from behind by its button, into the basis, which says what it shows
  await part.locator('button[aria-label*="Clay from behind"]').click()
  await part.locator('button', { hasText: 'This side into the basis' }).click()
  await expect.poll(async () => (await basisOf()).map((b) => b.shows), { timeout: 30_000 }).toEqual(['back'])
  await part.locator('button', { hasText: 'This side into the basis' }).click()
  await expect(page.locator('.toast', { hasText: 'in the basis already' })).toBeVisible()
  // dragged to a side
  const box = (await clay.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 70, box.y + box.height / 2, { steps: 8 }); await page.mouse.up()
  await page.screenshot({ path: 'node_modules/.e2e/w2f-clay-own.png' })
  // behind a new picture, as it is turned
  await part.locator('button', { hasText: 'Behind a new picture' }).click()
  const form = page.getByTestId('clay-form')
  await expect(form.locator('.st-around')).toHaveAttribute('data-state', 'there', { timeout: 30_000 })
  await expect(form.locator('#st-clay-which')).toHaveValue(`m:${lamp.id}`)
  await form.locator('button', { hasText: `Name ${name}` }).click()
  await oneAtATime(page)
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(tag)).map((j) => j.status), { timeout: 60_000 }).toEqual(['done'])
  const made = (await barJobs(tag))[0].recipe
  expect(made.clay).toMatchObject({ way: 'guide', taken: { member: lamp.id }, who: [{ profile_id: lamp.id }] })
  const turn = made.clay!.taken.view!.turn
  expect(Math.abs(turn)).toBeGreaterThan(5)                                                                       // the drag, not the button's 180
  expect(Math.abs(Math.abs(turn) - 180)).toBeGreaterThan(5)
  // both are in view: the buttons beside one turn that one
  await part.locator('button[aria-label*="Clay from the front"]').click()
  await part.locator('button', { hasText: 'This side into the basis' }).click()
  await expect.poll(async () => (await basisOf()).map((b) => b.shows), { timeout: 30_000 }).toEqual(['back', 'front'])
})

// ---- step 3d: somebody's clay is made in the Cast ---------------------------------------------------------------------------------------------
type ClayOf = { anim_ref_asset_id: string | null; anim_ref_back_asset_id: string | null; body_fit_from: string | null; shell_asset_id: string | null; model_asset_id: string | null; model_from: string | null; height_m: number | null; poses: Record<string, unknown>; body: { height_m: number } | null; sides: Record<string, { asset_id: string } | null> | null }
const madeOf = async (id: string) => (await api<{ versions: ClayOf[] }>('GET', `/story/profiles/${id}`)).versions[0]
const jobsFor = async (id: string, surface: string) => (await api<{ items: JobNow[] }>('GET', '/jobs?limit=200')).items.filter((j) => j.origin?.surface === surface && (j.origin as { ref?: string }).ref === id).map((j) => j.status)
/** Every word a clay shows, with what is folded away, for the ones the new version gave up (they stand in today's forms, which it uses too). */
async function oldWords(page: Page): Promise<string[]> {
  const unfoldAll = () => page.evaluate(async () => { for (let i = 0; i < 20; i++) { const shut = [...document.querySelectorAll<HTMLDetailsElement>('.st-part-body details:not([open])')]; if (!shut.length) return; for (const d of shut) d.open = true; await new Promise((r) => setTimeout(r, 60)) } })
  await unfoldAll()                                                                                                 // folds inside folds too
  for (const sel of ['.st-part-body [data-testid="run-more"]', '.st-part-body [data-testid$="-rack-toggle"]']) for (const el of await page.locator(sel).all()) if ((await el.getAttribute('aria-expanded')) !== 'true') await el.click()
  await unfoldAll()
  const texts = await page.locator('.st-parts-of, .st-member-clay').evaluateAll((roots) => roots.flatMap((r) => [r, ...r.querySelectorAll('*')].flatMap((e) => [...[...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? ''), e.getAttribute('title') ?? '', e.getAttribute('aria-label') ?? '', e.getAttribute('placeholder') ?? '']))
    .map((t) => t.trim()).filter(Boolean))
  return [...new Set(texts)].filter((t) => retired(t).length).map((t) => `${t} (${retired(t).join(', ')})`)
}
/** How tall the figure is that the 3D view holds. */
const figureNow = (page: Page) => page.evaluate(() => (window as unknown as { __loom2Stage?: { state(): { current: { objects: { kind: string; body: { height_m: number } | null }[] } | null } } }).__loom2Stage?.state().current?.objects.find((o) => o.kind === 'mannequin')?.body?.height_m ?? null)
/** The Cast with this one shown, and their clay instead of their pictures. */
async function theirClay(page: Page, name: string) {
  await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
  await page.locator('.st-member', { hasText: name }).click()
  await page.locator('.st-side-switch button', { hasText: 'Clay' }).click()
  const parts = page.getByTestId('member-parts')
  await expect(parts).toBeVisible({ timeout: 30_000 })
  return { parts, middle: page.getByTestId('member-clay'), part: (id: string) => parts.locator(`[data-part="${id}"]`), open: async (id: string) => { const p = parts.locator(`[data-part="${id}"]`); if (!((await p.getAttribute('class')) ?? '').includes('open')) await p.locator('.st-part-head button').first().click(); return p.locator('.st-part-body') } }
}
test('proto05: a character’s clay is made in the Cast, one part at a time: a picture from the front, the sizes, the 3D body, the skeleton, a pose; nothing starts that was not asked for', async ({ page }) => {
  test.setTimeout(180_000)
  const [a, b] = await studio(page, 2), name = `Nela ${Date.now().toString(36)}`
  const m = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'character' })
  const clay = await theirClay(page, name), jobs = async () => (await Promise.all(['body_fit', 'character_shell'].map((s) => jobsFor(m.id, s)))).map((x) => x.length)
  // nothing yet: the first part is open, the others say so, and the one that needs another first leads there
  await expect(clay.part('standing')).toHaveClass(/open/)
  await expect(clay.part('body').locator('.st-part-head')).toContainText('none yet')
  await clay.open('body')
  await expect(clay.part('body')).toContainText('It is made from a picture from the front.')
  await clay.part('body').locator('.st-part-body button', { hasText: 'Standing pictures' }).click()
  // chosen from the Sketches with a click; nothing is read by itself
  await clay.part('standing').locator('.st-slot[data-slot="front"] button', { hasText: 'Choose' }).click()
  const from = page.locator('.st-pick-from')
  await from.locator('.segmented button', { hasText: 'Sketches' }).click()
  await page.screenshot({ path: 'node_modules/.e2e/w3d-choose.png' })
  await from.locator(`button[data-id="${a}"]`).click()
  await expect.poll(async () => (await madeOf(m.id)).anim_ref_asset_id).toBe(a)
  await expect(from).toHaveCount(0)
  await expect(page.getByTestId('large-pictures').locator('[data-large="front"] img')).toBeVisible()
  await expect(clay.part('standing').locator('.st-part-head')).toContainText('front')
  await clay.part('standing').locator('.st-slot[data-slot="back"] button', { hasText: 'Choose' }).click()
  await from.locator('.segmented button', { hasText: 'Sketches' }).click()
  await from.locator(`button[data-id="${b}"]`).click()
  await expect.poll(async () => (await madeOf(m.id)).anim_ref_back_asset_id).toBe(b)
  await clay.part('standing').locator('.st-slot[data-slot="back"] button[aria-label*="take the picture out"]').click()
  await expect.poll(async () => (await madeOf(m.id)).anim_ref_back_asset_id).toBeNull()
  await page.locator('.toast button', { hasText: 'Undo' }).click()
  await expect.poll(async () => (await madeOf(m.id)).anim_ref_back_asset_id).toBe(b)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-standing.png' })
  expect.soft(await oldWords(page)).toEqual([])
  // opened with the tools and saved, the new one stands there
  await clay.part('standing').locator('.st-slot[data-slot="back"]').click({ button: 'right' })
  await page.locator('.ctx-menu .item', { hasText: 'edit the picture' }).click()
  await expect(page.locator('.st-over b')).toHaveText(`${name}, from behind`)
  await expect(page.locator('.st-picture canvas').first()).toBeVisible({ timeout: 30_000 })
  await barMenu(page, 'File', 'Save')
  await expect.poll(async () => { const now = (await madeOf(m.id)).anim_ref_back_asset_id; return !!now && now !== b }, { timeout: 30_000 }).toBe(true)
  await page.locator('.toast button', { hasText: 'Undo' }).first().click()
  await expect.poll(async () => (await madeOf(m.id)).anim_ref_back_asset_id).toBe(b)
  await page.locator('.st-over button', { hasText: 'Cast' }).first().click()
  await expect(clay.part('standing')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(500)
  expect(await jobs()).toEqual([0, 0])                                                                             // today's World reads it at once and makes the 3D body after it; here each has its button
  // the sizes, read from it: the 3D body does not follow by itself
  await clay.open('sizes')
  await clay.part('sizes').locator('button', { hasText: 'Read the sizes' }).click()
  await expect.poll(async () => (await madeOf(m.id)).body_fit_from, { timeout: 60_000 }).toBe(a)
  await expect(clay.part('sizes').locator('.st-part-head')).toContainText('m, read')
  await page.screenshot({ path: 'node_modules/.e2e/w3d-sizes.png' })
  expect.soft(await oldWords(page)).toEqual([])
  await page.waitForTimeout(500)
  expect(await jobs()).toEqual([1, 0])
  // set by hand, the figure in the view follows
  const high = clay.part('sizes').locator('.cast-body input[type="number"]').first()
  await high.fill('1.62'); await high.press('Tab')
  await expect.poll(async () => (await madeOf(m.id)).body?.height_m).toBe(1.62)
  await expect.poll(() => figureNow(page)).toBe(1.62)
  await clay.open('body')
  await expect(page.getByTestId('member-body-form')).toBeVisible()
  await clay.part('body').locator('button', { hasText: 'Make it' }).click()
  await expect.poll(async () => (await madeOf(m.id)).shell_asset_id, { timeout: 60_000 }).toBeTruthy()
  await expect(clay.part('body').locator('.st-part-head')).toContainText('made')
  await expect(page.getByTestId('member-3d').locator('canvas')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-body.png' })
  expect.soft(await oldWords(page)).toEqual([])
  // the joints over the picture
  await clay.open('skeleton')
  await expect(page.locator('.st-member-skeleton .skel-pane.ref')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.st-member-skeleton')).not.toContainText(/shell|reference|stage/i)
  await page.waitForTimeout(1000)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-skeleton.png' })
  expect.soft(await oldWords(page)).toEqual([])
  await clay.part('skeleton').locator('.segmented button', { hasText: 'Surface' }).click()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-surface.png' })
  expect.soft(await oldWords(page)).toEqual([])
  // the fitted hands and feet switched on: their numbers and their views are here, in the same words
  for (const f of ['own_hands', 'own_feet']) await clay.part('skeleton').locator(`[data-field="${f}"] button`).first().click()
  await expect.poll(async () => { const r = await api<{ own_hands: boolean; own_feet: boolean }>('GET', `/story/profiles/${m.id}/versions/v1/shell-rig`); return [r.own_hands, r.own_feet] }).toEqual([false, false])
  await page.screenshot({ path: 'node_modules/.e2e/w3d-fitted.png' })
  expect.soft(await oldWords(page)).toEqual([])
  for (const view of await page.locator('.st-member-skeleton .skel-strip .segmented button').all()) { await view.click(); await page.waitForTimeout(300); expect.soft(await oldWords(page)).toEqual([]) }
  await clay.part('skeleton').locator('.segmented button', { hasText: 'Joints' }).click()
  expect.soft(await oldWords(page)).toEqual([])
  await clay.part('skeleton').locator('.segmented button', { hasText: 'Surface' }).click()
  await page.locator('.st-member-skeleton .skel-strip .segmented button', { hasText: 'Surface' }).click()
  const rack = clay.part('skeleton').locator('[data-testid="shell-rack-toggle"]')
  await expect(rack).toBeVisible()
  if ((await rack.getAttribute('aria-expanded')) !== 'true') await rack.click()
  for (const f of ['own_hands', 'own_feet']) await clay.part('skeleton').locator(`[data-field="${f}"] button`).first().click()
  await expect.poll(async () => (await api<{ own_hands: boolean }>('GET', `/story/profiles/${m.id}/versions/v1/shell-rig`)).own_hands).toBe(true)
  // a pose of their own
  await clay.open('poses')
  await expect(page.getByTestId('member-3d').locator('canvas')).toBeVisible({ timeout: 30_000 })
  await expect(clay.part('poses')).toContainText('the model’s own')
  await page.locator('.st-clay-row button', { hasText: 'Pose' }).click()                                            // the joints show in the view
  await expect(page.locator('.st-clay-row button', { hasText: 'Done' })).toBeVisible()
  await clay.part('poses').locator('select').filter({ hasText: 'click one in the view' }).selectOption('r_elbow')
  const bend = clay.part('poses').locator('input[aria-label="x · y · z ° x"]')
  await bend.fill('-70'); await bend.press('Enter')
  await expect(clay.part('poses')).toContainText('(edited)')
  await page.screenshot({ path: 'node_modules/.e2e/w3d-poses.png' })
  expect.soft(await oldWords(page)).toEqual([])
  await page.locator('.st-clay-row').click()                                                                       // out of the field
  await page.keyboard.press('Delete')                                                                             // a key of today's Clay: nothing here is taken out by it
  await clay.part('poses').locator('button', { hasText: `Save for ${name}` }).click()
  await answer(page, 'Waiting')
  await expect.poll(async () => Object.keys((await madeOf(m.id)).poses ?? {})).toEqual(['Waiting'])
  await expect(clay.part('poses').locator('.st-part-head')).toContainText('1')
  await page.locator('.st-side-switch button', { hasText: 'Pictures' }).click()
  await expect(page.locator('.st-cast-part').first()).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/w3d-pictures.png' })
  // … and stands in a keyframe's own clay, with that pose to take
  await page.locator('.st-over .segmented button', { hasText: 'Sketches' }).click()
  const [k] = await keptAndOpen(page, [a])
  await sideOf(page, 'Clay')
  await page.getByTestId('clay-ways').locator('.st-begin-way[data-way="empty"] button.primary').click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 })
  const add = page.getByTestId('clay-add')
  await add.locator('button[data-source="cast"]').click()
  await add.locator('.preset-icon', { hasText: name }).first().click()
  await expect.poll(async () => (await clayOf(k))?.objects.map((o) => o.profile_id)).toEqual([m.id])
  await page.screenshot({ path: 'node_modules/.e2e/w3d-in-keyframe.png' })
})
test('proto05: a prop’s clay is made in the Cast from one picture or from its sides, or comes as a file, and is taken out again without a loss', async ({ page }) => {
  test.setTimeout(180_000)
  const [a, b] = await studio(page, 2), name = `Cup ${Date.now().toString(36)}`
  const m = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'prop' })
  const clay = await theirClay(page, name), from = page.locator('.st-pick-from')
  await expect(clay.part('model')).toHaveClass(/open/)
  await expect(clay.middle).toContainText(`${name} has no 3D model yet.`)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-prop-none.png' })
  expect.soft(await oldWords(page)).toEqual([])
  // made for it: the band opens on one shown this way, only Make there starts it, and what it makes lies ready to choose
  await clay.part('model').locator('.st-slot[data-slot="model"] button', { hasText: 'Make one' }).click()
  const words = page.locator('#st-words')
  await expect(words).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/w3d-make-one.png' })
  expect(await barJobs(name)).toEqual([])
  await words.fill(`@${name} on a plain ground, seen a little from above.`); await oneAtATime(page)
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(name)).map((j) => j.status), { timeout: 60_000 }).toEqual(['done'])
  const made = (await api<{ result: { asset_ids: string[] } }>('GET', `/jobs/${(await barJobs(name))[0].id}`)).result.asset_ids[0]
  await expect(from.locator(`button[data-id="${made}"]`)).toBeVisible({ timeout: 15_000 })
  await from.locator(`button[data-id="${made}"]`).click()
  await expect.poll(async () => (await madeOf(m.id)).anim_ref_asset_id).toBe(made)
  await clay.part('model').locator('.st-slot[data-slot="model"] button', { hasText: 'Another' }).click()                     // it has one now
  await from.locator('.segmented button', { hasText: 'Sketches' }).click()
  await from.locator(`button[data-id="${a}"]`).click()
  await expect.poll(async () => (await madeOf(m.id)).anim_ref_asset_id).toBe(a)
  await clay.part('model').locator('button', { hasText: 'Make it' }).click()
  await expect.poll(async () => (await madeOf(m.id)).model_from, { timeout: 60_000 }).toBe(a)
  await expect(page.getByTestId('member-3d').locator('canvas')).toBeVisible({ timeout: 30_000 })
  await clay.part('model').locator('#st-clay-high').fill('0.12'); await clay.part('model').locator('#st-clay-high').press('Enter')
  await expect.poll(async () => (await madeOf(m.id)).height_m).toBe(0.12)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-prop.png' })
  expect.soft(await oldWords(page)).toEqual([])
  // out, and back
  await clay.part('model').locator('button', { hasText: 'Take it out' }).click()
  await expect.poll(async () => (await madeOf(m.id)).model_asset_id).toBeNull()
  await page.locator('.toast', { hasText: 'taken out' }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(async () => (await madeOf(m.id)).model_asset_id).toBeTruthy()
  // from a file
  await clay.part('model').locator('button', { hasText: 'From a file' }).click()
  await answer(page, `${process.cwd().replace(/\\/g, '/')}/../orchestrator/tests/fixtures/motion/test_rig.glb`)
  await expect.poll(async () => (await madeOf(m.id)).model_from, { timeout: 30_000 }).toBeNull()
  await expect(clay.part('model').locator('.st-part-head')).toContainText('from a file')
  // its sides
  await clay.open('sides')
  for (const [slot, id] of [['side_front', a], ['side_left', b]] as const) {
    await clay.part('sides').locator(`.st-slot[data-slot="${slot}"] button`, { hasText: 'Choose' }).click()
    await from.locator('.segmented button', { hasText: 'Sketches' }).click()
    await from.locator(`button[data-id="${id}"]`).click()
    await expect(from).toHaveCount(0)
  }
  await expect.poll(async () => { const s = (await madeOf(m.id)).sides; return [s?.front?.asset_id, s?.left?.asset_id, s?.back?.asset_id ?? null] }).toEqual([a, b, null])
  await clay.part('sides').locator('.st-slot[data-slot="side_right"] button', { hasText: 'Turn the front' }).click()   // opens the settings; nothing starts
  await page.screenshot({ path: 'node_modules/.e2e/w3d-turn.png' })
  await page.screenshot({ path: 'node_modules/.e2e/w3d-sides.png' })
  expect.soft(await oldWords(page)).toEqual([])
})

type PlaceNow = { anim_ref_asset_id: string | null
  place_set: { kind: string; sizes: Record<string, number>; faces: { id: string; baked_asset_id: string | null; filled: boolean; material: string }[]; blocks: unknown[] | null } | null
  pano: { photo_asset_id: string | null; picture_asset_id: string | null; relief_asset_id: string | null; relief_from: string | null; piece_id: string | null; sky_asset_id: string | null } | null
  pieces: { id: string; sky: { kind: string; asset_id: string | null } | null }[] }
test('proto05: a place’s clay is made in the Cast: its set from a picture and without one, the picture all round, its sky; each tool starts only what it names, and the place stands in a keyframe’s clay', async ({ page }) => {
  test.setTimeout(240_000)
  const [a, b] = await studio(page, 2), name = `Tearoom ${Date.now().toString(36)}`
  const m = await api<{ id: string }>('POST', '/story/profiles', { name, cls: 'place', appearance: 'a small tearoom with a tiled floor' })
  const now = async () => (await api<{ revision: number; versions: PlaceNow[] }>('GET', `/story/profiles/${m.id}`)), ver = async () => (await now()).versions[0]
  const jobs = async () => (await Promise.all(['set_fit', 'set_fill', 'panorama', 'panorama_depth'].map((s) => jobsFor(m.id, s)))).map((x) => x.length)
  const clay = await theirClay(page, name), from = page.locator('.st-pick-from'), fold = (id: string) => clay.parts.locator(`[data-fold="${id}"]`), view3d = page.getByTestId('member-3d').locator('canvas')
  const unfold = async (id: string) => { if ((await fold(id).getAttribute('open')) === null) await fold(id).locator('summary').first().click() }
  const see = async (what: string) => { await clay.middle.locator('.st-clay-row .segmented button', { hasText: what }).click() }
  // nothing yet: two ways to begin, side by side
  await expect(clay.part('set')).toHaveClass(/open/)
  await expect(clay.middle).toContainText('is built from a picture of the place')
  await expect(clay.middle.locator('button', { hasText: 'A corridor' })).toBeVisible()
  await page.screenshot({ path: 'node_modules/.e2e/w3d-place-none.png' })
  expect.soft(await oldWords(page)).toEqual([])
  // without a picture: laid out of blocks, seen in 3D at once; taken out again, and back
  await clay.middle.locator('button', { hasText: 'A corridor' }).click()
  await expect.poll(async () => (await ver()).place_set?.kind, { timeout: 30_000 }).toBe('corridor')
  await expect(view3d).toBeVisible({ timeout: 30_000 })
  await expect(clay.part('set').locator('.st-part-head')).toContainText('a corridor')
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-place-blocks.png' })
  expect.soft(await oldWords(page)).toEqual([])
  await clay.part('set').locator('button', { hasText: 'Take the set out' }).click()
  await expect.poll(async () => (await ver()).place_set).toBeNull()
  await page.locator('.toast', { hasText: 'taken out' }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(async () => (await ver()).place_set?.kind).toBe('corridor')
  await clay.part('set').locator('button', { hasText: 'Take the set out' }).click()
  await expect.poll(async () => (await ver()).place_set).toBeNull()
  // from a picture: chosen with a click — asked for in the menu while the pictures show, too — and built by its button
  await page.locator('.st-side-switch button', { hasText: 'Pictures' }).click()
  await page.locator('.st-menus button', { hasText: /^Cast$/ }).click()
  for (const x of ['Clay', 'Set', 'Its picture']) await page.locator('.ctx-menu .item', { hasText: new RegExp(`^${x}`) }).last().hover()
  await page.locator('.ctx-menu .item', { hasText: 'choose a picture' }).last().click()
  await expect(from).toBeVisible({ timeout: 15_000 })
  await from.locator('button[aria-label="close"]').click()
  await clay.part('set').locator('.st-slot[data-slot="set"] button', { hasText: 'Choose' }).click()
  await from.locator('.segmented button', { hasText: 'Sketches' }).click()
  await from.locator(`button[data-id="${a}"]`).click()
  await expect.poll(async () => (await ver()).anim_ref_asset_id).toBe(a)
  await expect(clay.middle.locator('.set-view img')).toBeVisible()
  await page.waitForTimeout(500)
  expect(await jobs()).toEqual([0, 0, 0, 0])
  await clay.part('set').locator('button', { hasText: 'Build it' }).click()
  await expect(clay.part('set').locator('[data-status]')).toContainText('not fitted', { timeout: 30_000 })                     // the stand-in's depth is a bare triangle
  expect(await jobs()).toEqual([1, 0, 0, 0])
  // … as a fit leaves it: drawn over its picture, cast on the faces by itself
  await api('PUT', `/story/profiles/${m.id}/versions/v1/set`, { revision: (await now()).revision, place_set: { kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 }, parts: {}, faces: [], baked_key: null,
    sources: [{ asset_id: a, camera: { pos: [0.3, 1.6, 2], target: [0.1, 1.3, -3], roll: 0, focal_mm: 24, sensor_mm: 36 }, relief_asset_id: null, assumed: ['front', 'height'], lens_deg: 73.7 }] } })
  await expect(clay.middle.locator('.set-overlay polygon.face')).not.toHaveCount(0, { timeout: 15_000 })
  await expect.poll(async () => (await ver()).place_set?.faces.filter((f) => f.baked_asset_id).length ?? 0, { timeout: 30_000 }).toBe(5)
  const pic = (await clay.middle.locator('.set-view').boundingBox())!, room = (await clay.middle.boundingBox())!
  expect(pic.width).toBeGreaterThan(room.width * 0.6)                                                               // as large as it fits, and whole
  expect(pic.y + pic.height).toBeLessThanOrEqual(room.y + room.height)
  const foot = (await clay.middle.locator('[data-handle="back"] .hit').boundingBox())!
  await page.mouse.move(foot.x + foot.width / 2, foot.y + foot.height / 2); await page.mouse.down(); await page.mouse.move(foot.x + foot.width / 2, foot.y + foot.height / 2 - 30, { steps: 6 }); await page.mouse.up()
  await expect.poll(async () => (await ver()).place_set?.sizes.depth ?? 0).toBeGreaterThan(6.2)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-place-set.png' })
  await clay.part('set').locator('button', { hasText: 'Cast its picture again' }).click()
  await expect(clay.part('set').locator('[data-status]')).not.toContainText('changed since', { timeout: 30_000 })
  // one face painted, as what is written beside it
  await unfold('paint')
  const wall = clay.part('set').locator('.set-face[data-face="wall_left"]')
  await wall.locator('input').fill('pale green tiles'); await wall.locator('input').press('Enter')
  await expect.poll(async () => (await ver()).place_set?.faces.find((f) => f.id === 'wall_left')?.material).toBe('pale green tiles')
  await wall.locator('button[aria-label="paint the left wall"]').click()
  await expect.poll(async () => (await ver()).place_set?.faces.filter((f) => f.filled).map((f) => f.id), { timeout: 60_000 }).toEqual(['wall_left'])
  expect(await jobs()).toEqual([1, 1, 0, 0])
  await page.screenshot({ path: 'node_modules/.e2e/w3d-place-paint.png' })
  expect.soft(await oldWords(page)).toEqual([])
  await see('3D')
  await expect(view3d).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-place-3d.png' })
  await see('Picture')
  // all round: from words, then its depth, then it is stood in the place; each has its button
  await clay.open('round')
  await expect(clay.middle).toContainText('There is no picture all round')
  await page.screenshot({ path: 'node_modules/.e2e/w3d-round-none.png' })
  await fold('words').locator('.round-words[data-word="prompt_text"] textarea').fill('a tearoom, its windows on one side, the counter on the other'); await page.keyboard.press('Tab')
  await fold('words').locator('button', { hasText: 'Make it' }).click()
  await expect(page.getByTestId('round-strip')).toBeVisible({ timeout: 30_000 })
  const strip = (await page.getByTestId('round-strip').boundingBox())!
  await page.mouse.move(strip.x + strip.width * 0.7, strip.y + strip.height / 2); await page.mouse.down(); await page.mouse.move(strip.x + strip.width * 0.45, strip.y + strip.height / 2, { steps: 6 }); await page.mouse.up()
  await expect(page.getByTestId('round-strip')).toHaveAttribute('data-heading', /^(8|9)\d/)
  await unfold('around')
  await clay.part('round').locator('.st-slot[data-slot="photo"] button', { hasText: 'Choose' }).click()
  await from.locator('.segmented button', { hasText: 'Sketches' }).click()
  await from.locator(`button[data-id="${b}"]`).click()
  await expect.poll(async () => (await ver()).pano?.photo_asset_id).toBe(b)
  await expect(from).toHaveCount(0)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-round.png' })
  expect.soft(await oldWords(page)).toEqual([])
  expect(await jobs()).toEqual([1, 1, 1, 0])
  await clay.part('round').locator('button', { hasText: 'Read its depth' }).click()
  await expect.poll(async () => { const p = (await ver()).pano; return !!p?.relief_asset_id && p.relief_from === p.picture_asset_id }, { timeout: 30_000 }).toBe(true)
  await unfold('stand')
  await clay.part('round').locator('button', { hasText: 'Stand it in the place' }).click()
  await expect.poll(async () => { const v = await ver(); return v.pieces.some((x) => x.id === v.pano?.piece_id) }, { timeout: 30_000 }).toBe(true)
  await expect(clay.part('round').locator('.st-part-head')).toContainText('standing')
  await expect(view3d).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-round-3d.png' })
  expect.soft(await oldWords(page)).toEqual([])
  // the sky: the band opens on one, without the place in its words, and Undo gives the words back; then one all round, put on
  await clay.open('sky')
  await see('Picture')
  await expect(clay.middle).toContainText('has no sky yet')
  await page.screenshot({ path: 'node_modules/.e2e/w3d-sky-none.png' })
  await clay.part('sky').locator('.st-slot[data-slot="sky"] button', { hasText: 'Make one' }).click()
  await expect(page.locator('#st-words')).toBeVisible()
  await expect(page.locator('.st-make')).not.toContainText(name)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-sky-make.png' })
  await fold('sky').locator('.round-words[data-word="prompt_text"] textarea').fill('high thin clouds at noon'); await page.keyboard.press('Tab')
  await fold('sky').locator('button', { hasText: 'Make it' }).click()
  await expect.poll(async () => !!(await ver()).pano?.sky_asset_id, { timeout: 30_000 }).toBe(true)
  expect((await ver()).pieces.some((x) => x.sky)).toBe(false)                                                        // made is not on it yet
  await clay.part('sky').locator('button', { hasText: 'Put it on, all round' }).click()
  await expect.poll(async () => (await ver()).pieces.find((x) => x.sky)?.sky?.kind).toBe('dome')
  await expect(view3d).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-sky-3d.png' })
  expect.soft(await oldWords(page)).toEqual([])
  expect(await jobs()).toEqual([1, 1, 2, 1])
  await clay.part('sky').locator('button', { hasText: 'Paint where its ends meet' }).click()
  await expect(clay.part('round')).toHaveClass(/open/)
  await expect(page.getByTestId('round-strip')).toHaveAttribute('data-heading', '180')
  // … and the place stands in a keyframe's own clay
  await page.locator('.st-over .segmented button', { hasText: 'Sketches' }).click()
  const [k] = await keptAndOpen(page, [a])
  await sideOf(page, 'Clay')
  await page.getByTestId('clay-ways').locator('.st-begin-way[data-way="empty"] button.primary').click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('clay-add').locator('button[data-source="cast"]').click()
  await page.getByTestId('clay-add').locator('.preset-icon', { hasText: name }).first().click()
  await expect.poll(async () => (await clayOf(k))?.objects.some((o) => o.profile_id === m.id)).toBe(true)
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3d-place-in-keyframe.png' })
})

type CastPlace = { place_set: { surfaces?: Record<string, { kind: string; asset_id: string; casts?: { source_asset_id: string; in_place: boolean }[]; under?: unknown }> }; basis?: unknown }
test('proto05: a keyframe’s picture is cast onto its place without whoever stands in it, stays with the place, is taken off again, and the place seen from a camera goes into its basis', async ({ page }) => {
  test.setTimeout(180_000)
  const [a, b] = await studio(page, 2), tag = Date.now().toString(36), yard = `Yard ${tag}`
  const m = await api<{ id: string; revision: number }>('POST', '/story/profiles', { name: yard, cls: 'place' })
  await api('PUT', `/story/profiles/${m.id}/versions/v1/set`, { revision: m.revision, place_set: { kind: 'room', sizes: { width: 6, depth: 6, height: 2.8 }, parts: {}, faces: [], baked_key: null, sources: [] } })
  const st = await api<{ id: string } & Record<string, unknown>>('POST', '/stages', { name: `Yard ${tag}` }), T = (pos: number[], rot = [0, 0, 0]) => ({ pos, rot, scale: [1, 1, 1] })
  await api('PUT', `/stages/${st.id}`, { ...st, objects: [{ id: 'set_y', kind: 'set', name: yard, preset: 'built', profile_id: m.id, version: 'v1', transform: T([0, 0, 0]), visible: true, locked: false },
    { id: 'fig', kind: 'mannequin', name: 'Somebody', preset: 'adult', profile_id: null, version: null, body: null, transform: T([0, 0, -1]), pose: { preset: null, joints: {} }, visible: true, locked: false }],
    cameras: [{ id: 'cam_1', name: 'Wide', pos: [0, 1.5, 2.5], target: [0, 1.3, -3], roll: 0, focal_mm: 24, sensor_mm: 36 }], active_camera: 'cam_1' })
  const surfaces = async () => (await api<{ versions: CastPlace[] }>('GET', `/story/profiles/${m.id}`)).versions[0].place_set.surfaces ?? {}
  const casts = async () => Object.fromEntries(Object.entries(await surfaces()).map(([k, x]) => [k, x.casts?.length ?? 0])), jobs = async () => (await api<{ items: { id: string }[] }>('GET', '/jobs?limit=1')).items[0]?.id
  const [k] = await keptAndOpen(page, [a])
  await sideOf(page, 'Clay')
  const today = page.getByTestId('clay-ways').locator('.st-begin-way[data-way="scene"]')
  await today.locator('select[aria-label="which arrangement"]').selectOption({ label: `Yard ${tag}` })
  await today.locator('button.primary').click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 })
  await expect.poll(async () => (await clayOf(k))?.objects.length).toBe(2)
  // asked for in the menu: the place is picked and the form stands open; nothing is cast yet
  const before = await jobs(), form = page.getByTestId('cast-on'), shown = page.getByTestId('cast-preview')
  await page.locator('.st-menus button', { hasText: /^Clay$/ }).click()
  await page.locator('.ctx-menu .item', { hasText: 'Cast a picture on the place' }).last().click()
  await expect(shown).toHaveAttribute('data-state', 'there', { timeout: 30_000 })
  const clear = () => shown.locator('canvas').evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (!d[i]) n++; return n / (d.length / 4) })
  await expect.poll(clear).toBeGreaterThan(0.01)                                                                       // whoever stands there is left out …
  expect(await clear()).toBeLessThan(0.5)
  await form.locator('label', { hasText: 'stands before it in the clay' }).locator('input').uncheck()
  await expect.poll(clear).toBe(0)                                                                                    // … unless they shall not be
  await form.locator('label', { hasText: 'stands before it in the clay' }).locator('input').check()
  await expect.poll(clear).toBeGreaterThan(0.01)
  expect(await casts()).toEqual({})
  await page.screenshot({ path: 'node_modules/.e2e/w3e-form.png' })
  expect.soft(await oldWords(page)).toEqual([])
  await form.locator('button', { hasText: 'Cast it' }).click()
  await expect(page.locator('.toast', { hasText: `The picture lies on ${yard}, without who stands in it` })).toBeVisible({ timeout: 60_000 })
  const first = await surfaces()
  expect(Object.keys(first)).toEqual(expect.arrayContaining(['wall_back', 'floor'])); expect(first.wall_back).toMatchObject({ kind: 'projected', casts: [{ in_place: true }], under: null })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: 'node_modules/.e2e/w3e-cast.png' })
  // another picture over it, chosen in the small Bin; then in the Cast both are listed, each to be taken off
  await form.locator('button', { hasText: 'Another picture' }).click()
  const bin = form.getByTestId('small-bin'), other = bin.locator(`button[data-id="${b}"]`)
  await bin.locator('.st-home', { hasText: 'Imports' }).click()
  await other.click()
  await expect(form).toContainText('The keyframe’s own picture again')
  await expect(shown).toHaveAttribute('data-state', 'there')
  await form.locator('button', { hasText: 'Cast it' }).click()
  await expect.poll(async () => (await casts()).wall_back, { timeout: 60_000 }).toBe(2)
  // 3f: with a wider lens the camera sees more of the place than the picture shows, and the form of the clay behind a picture says how much is grey
  const lens = async (mm: number) => { const f = page.locator('.st-lens input'); await f.fill(String(mm)); await f.press('Enter'); await expect.poll(async () => (await clayOf(k))?.cameras[0].focal_mm).toBe(mm) }
  await lens(16)
  await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
  await expect(page.getByTestId('clay-bare')).toContainText(/About \d\d % of it is plain grey/, { timeout: 30_000 })
  await page.screenshot({ path: 'node_modules/.e2e/w3f-grey.png' })
  await page.locator('.st-form-head', { hasText: 'Clay behind the picture' }).locator('button').click()
  await lens(24)
  await page.locator('.st-side').getByRole('button', { name: 'Show them in the Cast' }).click()
  await expect(page.locator('.st-over .segmented button', { hasText: 'Cast' })).toBeVisible()
  const clay = await theirClay(page, yard), rows = page.getByTestId('cast-row')
  await clay.open('set')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('the back wall')
  await expect(page.getByTestId('member-3d').locator('canvas')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(2500)
  await page.screenshot({ path: 'node_modules/.e2e/w3e-list.png' })
  expect.soft(await oldWords(page)).toEqual([])
  const both = await surfaces()
  await rows.last().locator('button[aria-label="take it off"]').click()
  await expect.poll(async () => (await casts()).wall_back, { timeout: 60_000 }).toBe(1)
  expect((await surfaces()).wall_back.casts![0].source_asset_id).toBe(both.wall_back.casts![1].source_asset_id)
  await page.locator('.toast', { hasText: 'taken off' }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(surfaces).toEqual(both)
  await clay.part('set').locator('button', { hasText: 'Cast them all again' }).click()
  await expect(page.locator('.toast', { hasText: 'cast on it again' })).toBeVisible({ timeout: 60_000 })
  expect((await casts()).wall_back).toBe(2)
  for (const n of [1, 0]) { await rows.first().locator('button[aria-label="take it off"]').click(); await expect(rows).toHaveCount(n, { timeout: 60_000 }) }
  expect(await surfaces()).toEqual({})                                                                                // as it was before the first
  // what is in view, and what the keyframe's camera sees of it, as basis pictures
  const basis = async () => (await castNow()).members.find((x) => x.id === m.id)!.versions[0].basis.length
  await clay.middle.locator('button', { hasText: 'Into the basis' }).click()
  await expect.poll(basis, { timeout: 30_000 }).toBe(1)
  await page.locator('.toast', { hasText: `One more basis picture of ${yard}` }).locator('button', { hasText: 'Undo' }).click()
  await expect.poll(basis).toBe(0)
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').first().dblclick()
  await sideOf(page, 'Clay')
  await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
  await page.locator('#st-words').fill(`Rain on @${yard} at night.`)
  await expect(page.getByTestId('clay-bare')).toHaveCount(0)                                                            // no picture lies on it at all: that is clay, as it is meant
  await page.getByTestId('clay-form').locator(`button[aria-label="take one of ${yard} from this camera"]`).click()
  await expect.poll(basis, { timeout: 30_000 }).toBe(1)
  await page.screenshot({ path: 'node_modules/.e2e/w3e-basis.png' })
  expect(await jobs()).toBe(before)                                                                                   // all of it without a job
})

test('proto05: more people in a picture than its words name is a note on the picture; That is right takes it away, and new pictures are counted when asked', async ({ page }) => {
  const [a, b] = await studio(page, 2), name = `Mara ${Date.now().toString(36)}`
  const mara = await api<{ id: string; current: string }>('POST', '/story/profiles', { name, cls: 'character' })
  for (const id of [a, b]) await api('POST', `/cast/pictures/${id}/who`, { member: mara.id, version: mara.current, document_id: null })
  const sketch = (id: string) => page.locator(`.st-sketch[data-id="${id}"]`), note = (id: string) => sketch(id).locator('.st-count')
  await sketch(a).click(); await sketch(b).click({ modifiers: ['Control'] })
  await barMenu(page, 'Image', 'Count the people')
  const form = page.getByTestId('count-form')
  await expect(form).toContainText('In 2 picked pictures')
  await expect(note(a)).toHaveCount(0)
  await form.locator('button.primary', { hasText: 'Count in 2 pictures' }).click()
  await expect(note(a)).toHaveText('2 people, 1 named', { timeout: 30_000 })
  await expect(note(b)).toBeVisible()
  await expect(page.getByTestId('counted')).toContainText('2 with more people than named')
  await page.screenshot({ path: 'node_modules/.e2e/w2f-count.png' })
  await note(a).click()
  await page.locator('.ctx-menu button.item', { hasText: 'That is right' }).click()
  await expect(note(a)).toHaveCount(0)
  await expect(note(b)).toBeVisible()
  await page.locator('.toast', { hasText: 'that many belong in it' }).locator('button', { hasText: 'Undo' }).click()
  await expect(note(a)).toBeVisible()
  // counted after each new picture, once it is switched on
  await form.locator('label.chk', { hasText: 'in every new picture' }).click()
  await page.locator('#st-words').fill(`@${name} waits`)
  await oneAtATime(page)
  await page.locator('.st-make button.primary').click()
  await expect.poll(async () => (await barJobs(name)).map((j) => j.status), { timeout: 60_000 }).toEqual(['done'])
  expect((await barJobs(name))[0].recipe.count_after).toMatchObject({ words: 'person' })
  await expect(page.locator('.st-count')).toHaveCount(3, { timeout: 30_000 })
})

// ---- 2g: the look ---------------------------------------------------------------------------------------------------------------------------
type LooksNow = { board: string | null; looks: { id: string; name: string; words: string; sentence: string; own_sentence: boolean; shown: boolean; pictures: { asset_id: string }[]; loras: { model_id: string; strength: number }[]; grade: { type: string; on: boolean; opacity: number; params: Record<string, unknown> }[] }[]; keyframes: { keyframe: string; look: string | null; made: string; redone: { picture: string }[] }[] }
const looksNow = () => api<LooksNow>('GET', '/looks')
/** What a scenario does with looks, without leaving the board one of its own: every later picture would be made in it. */
async function withoutLooks(fn: () => Promise<void>) {
  const had = new Set((await looksNow()).looks.map((l) => l.id)), was = (await looksNow()).board
  await api('PUT', '/looks/board', { look: null })
  try { await fn() } finally {
    for (const l of (await looksNow()).looks) if (!had.has(l.id)) await api('DELETE', `/looks/${l.id}`)
    await api('PUT', '/looks/board', { look: was })
  }
}
/** The light of a picture on the screen, 0 to 255. */
const light = (el: import('@playwright/test').Locator) => el.evaluate(async (img: HTMLImageElement) => {
  await img.decode()
  const c = document.createElement('canvas'), x = c.getContext('2d')!
  c.width = c.height = 8
  const r = await createImageBitmap(await (await fetch(img.src)).blob())
  x.drawImage(r, 0, 0, 8, 8)
  const d = x.getImageData(0, 0, 8, 8).data
  let s = 0
  for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3
  return s / 64
})

test('proto05: a look is made in the Cast from words, pictures and a grade; the board shows the grade, a button takes it off, and it goes into a picture as layers', async ({ page }) => {
  await withoutLooks(async () => {
    const [a, b, c, d] = await studio(page, 4), name = `Rain ${Date.now().toString(36)}`
    await api('POST', '/board/keep', { ids: [a, b], after: null, first: false, again: false })
    const mine = async () => (await looksNow()).looks.find((l) => l.name.startsWith(name))
    await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
    await page.locator('.st-looks button', { hasText: 'New look' }).click()
    await page.locator('.modal input').fill(name); await page.locator('.modal button', { hasText: 'Make it' }).click()
    const panel = page.getByTestId('look-panel'), row = page.locator('.st-looks .st-member', { hasText: name }), pics = page.locator('.st-cast-part[aria-label="pictures of the look"] .st-part')
    await expect(row).toHaveClass(/active/)
    await expect(page.locator('.st-members [aria-label="the cast"] .active')).toHaveCount(0)
    await panel.locator('#st-l-words').fill('cold rain light, sodium lamps')
    await expect.poll(async () => (await mine())?.words).toBe('cold rain light, sodium lamps')
    // its pictures: from the Sketches with a click, moved by the mouse, taken out and back
    const add = async (id: string) => page.locator(`.st-offer button[data-id="${id}"]`).click()
    await page.locator('.st-add-basis button').click(); await page.locator('.ctx-menu .item', { hasText: 'From the Sketches' }).click()
    await add(c); await add(d)
    await expect(pics).toHaveCount(2)
    await pics.nth(1).click(); await barMenu(page, 'Board', 'Earlier')
    await expect.poll(async () => (await mine())!.pictures.map((p) => p.asset_id)).toEqual([d, c])
    await expect(pics.nth(1)).toHaveAttribute('data-id', c)                                                       // the page has it too: a pointer over a tile that moves away is over nothing
    await pics.nth(1).hover(); await pics.nth(1).locator('.st-keep').click()
    await expect(pics).toHaveCount(1)
    await page.locator('.toast button', { hasText: 'Undo' }).last().click()
    await expect(pics).toHaveCount(2)
    // the models are shown them only when that is switched on (D297); the sentence about them: changed, and as it was
    await expect(page.locator('.st-cast-part[aria-label="pictures of the look"] h3')).toContainText('not shown to the models')
    await expect(panel.locator('#st-l-sentence')).toHaveCount(0)
    await panel.locator('label', { hasText: 'show its pictures to the models' }).locator('input').click()
    await expect.poll(async () => (await mine())!.shown).toBe(true)
    await panel.locator('#st-l-sentence').fill('Light it like {pictures}.')
    await expect.poll(async () => (await mine())!.own_sentence).toBe(true)
    await panel.locator('button', { hasText: 'back to the default' }).click()
    await expect(panel.locator('#st-l-sentence')).toHaveValue(/light, the colours and the texture of \{pictures\}/)
    // the grade: an adjustment with its own controls, over every keyframe on the look's page
    const boardIn = page.locator('.st-cast-part[aria-label="the board in it"] .st-part')
    await expect(boardIn).toHaveCount(2)
    const plain = await light(boardIn.nth(0).locator('img'))
    await panel.locator('.st-grade button', { hasText: 'Add an adjustment' }).click()
    await page.locator('.ctx-menu .item', { hasText: 'Exposure' }).click()
    const step = panel.locator('.st-grade-one[data-type="exposure"]'), stops = step.locator('.st-grade-body input').first()
    await stops.fill('-2'); await stops.press('Enter')
    await expect.poll(async () => (await mine())!.grade.map((g) => g.type)).toEqual(['exposure'])
    await expect.poll(async () => light(boardIn.nth(0).locator('img')), { timeout: 20_000 }).toBeLessThan(plain * 0.75)
    await page.screenshot({ path: 'node_modules/.e2e/w2g-look.png' })
    // the first look is the board's, until that is taken back
    const tiles = page.locator('.st-board .st-tile img'), src = (i: number) => tiles.nth(i).getAttribute('src')
    await page.locator('.st-over button', { hasText: 'The board’s look' }).click()
    await expect(row.locator('svg')).toHaveCount(0)
    await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
    expect(await src(0)).not.toContain('/graded/')
    await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
    await expect(row).toHaveClass(/active/)
    await page.locator('.st-over button', { hasText: 'Make it the board’s look' }).click()
    await expect(row.locator('svg')).toBeVisible()
    await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
    await expect.poll(() => src(0)).toContain('/graded/')
    await page.locator('.st-over button[aria-label^="Grade over the board"]').click()
    await expect.poll(() => src(0)).not.toContain('/graded/')
    await page.locator('.st-over button[aria-label^="Grade over the board"]').click()
    await expect.poll(() => src(1)).toContain('/graded/')
    // one keyframe has none
    await contextSub(page, page.locator('.st-board .st-tile').nth(1), 'Look', 'None')
    await expect.poll(() => src(1)).not.toContain('/graded/')
    // the grade into the picture, as a layer; once saved, the board lays none over it
    await page.locator('.st-board .st-tile').nth(0).dblclick()
    await expect(page.locator('.st-picture canvas').first()).toBeVisible()
    await page.locator('[data-testid="keyframe-panel"] button', { hasText: 'Put the grade into the picture' }).click()
    await expect(page.locator('.toast', { hasText: 'One layer on top of the picture' })).toBeVisible()
    await barMenu(page, 'File', 'Save')
    await expect.poll(async () => { const k = (await boardNow()).keyframes.find((x) => x.sketches.includes(a)) as unknown as { picture: string; graded: string[] } | undefined; return !!k && k.graded.includes(k.picture) }, { timeout: 30_000 }).toBe(true)
    await expect(page.locator('.st-strip .st-tile img').first()).not.toHaveAttribute('src', /graded/)
    await expect(page.locator('[data-testid="keyframe-panel"] label.chk', { hasText: 'the grade lies over this picture' }).locator('input')).not.toBeChecked()
  })
})

test('proto05: the look goes along with the next picture; each of its parts can be left out, and keyframes are made again in it beside the old ones', async ({ page }) => {
  await withoutLooks(async () => {
    const [a, b, c, d] = await studio(page, 4), t = Date.now().toString(36), name = `Rain ${t}`
    await api('POST', '/board/keep', { ids: [a, b], after: null, first: false, again: false })
    const form = page.locator('#st-part-look'), head = form.locator('.st-part-head'), which = form.locator('#st-look-which'), last = async () => (await barJobs(t))[0].recipe as unknown as { style_id: string | null; style_without: string[]; refs: { asset_id: string }[]; style_text: string | null }
    const id = (await api<LooksNow>('POST', '/looks', { name, copy_of: null })).looks.find((l) => l.name === name)!.id
    await api('PATCH', `/looks/${id}`, { words: 'cold rain light', pictures: [c, d], propose_sentence: false })
    await api('PUT', '/looks/board', { look: null })
    await expect(head).toContainText('none')
    await api('PUT', '/looks/board', { look: id })
    await expect(head).toContainText(name)                                                                        // folded, it says which
    await page.locator('#st-words').fill(`a quay ${t}`)
    await unfold(page, 'look')
    await expect(form).toContainText('cold rain light')
    await expect(form.locator('[data-part="pictures"]')).toContainText('not shown to the models')                 // D297: they stay on its page until that is switched on
    await expect(form.locator('.st-with-one')).toHaveCount(0)
    await api('PATCH', `/looks/${id}`, { shown: true, propose_sentence: false })
    await expect(form.locator('.st-with-one.goes')).toHaveCount(2)
    await expect(form).toContainText('images 1 and 2')
    await page.screenshot({ path: 'node_modules/.e2e/w2g-bar.png' })
    const make = async (n: number) => { await page.locator('.st-make button.primary').click(); await expect.poll(async () => (await barJobs(t)).filter((j) => j.status === 'done').length, { timeout: 60_000 }).toBe(n) }
    await oneAtATime(page)
    await make(1)
    expect(await last()).toMatchObject({ style_id: id, refs: [{ asset_id: c }, { asset_id: d }] })
    expect((await last()).style_text).toBe('cold rain light')
    // without its pictures; then without the look
    await form.locator('[data-part="pictures"] input').click()
    await expect(form.locator('.st-with-one.out')).toHaveCount(2)
    await make(2)
    expect(await last()).toMatchObject({ style_id: id, style_without: ['pictures'], refs: [] })
    await which.selectOption('none')
    await expect(head).toContainText('none')
    await make(3)
    expect((await last()).style_id ?? null).toBeNull()
    expect((await last()).style_text ?? '').toBe('')
    // More like this brings the look back as it went
    const made = (await api<{ items: { id: string; prompt_text: string; params: { recipe?: { style_without?: string[] } } }[] }>('GET', '/assets?limit=40')).items.find((x) => x.prompt_text?.includes(t) && x.params.recipe?.style_without?.includes('pictures'))!
    await page.locator(`.st-sketch[data-id="${made.id}"]`).click({ button: 'right' })
    await page.locator('.ctx-menu .item', { hasText: 'More like this' }).click()
    await expect(form.locator('[data-part="pictures"] input')).not.toBeChecked()
    await expect(form.locator('[data-part="words"] input')).toBeChecked()
    // the board: neither picture was made with it; both again, seen as they will be sent, and only by the form's own button
    await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
    await page.locator('.st-looks .st-member', { hasText: name }).click()
    const part = page.locator('.st-cast-part[aria-label="the board in it"]'), redo = page.getByTestId('look-redo-form')
    await expect(part).toContainText(`2 were not made with ${name}`)
    await part.locator('button', { hasText: 'Pick those not made with it' }).click()
    await part.locator('button', { hasText: 'Redo in this look' }).click()
    await expect(redo).toContainText('The whole picture of keyframes 1 and 2.')
    await expect(redo.locator('.st-as-sent')).toContainText('cold rain light')
    await expect(redo.locator('.st-with-one.goes')).toHaveCount(2)
    expect(await jobsOf('look-redo')).toHaveLength(0)
    await page.screenshot({ path: 'node_modules/.e2e/w2g-redo.png' })
    await redo.locator('button.primary', { hasText: 'Redo 2 keyframes' }).click()
    await expect(part.locator('.st-part.new')).toHaveCount(2, { timeout: 60_000 })
    const sent = (await jobsOf('look-redo')).map((j) => j.recipe.refs!.map((r) => r.asset_id))
    expect(sent.map((r) => r[0]).sort()).toEqual([a, b].sort())                                                   // the keyframe's own picture first, the look's after it
    for (const r of sent) expect(r.slice(1)).toEqual([c, d])
    expect((await boardNow()).keyframes.map((k) => k.picture)).toEqual([a, b])                                    // nothing on the board changed
    await page.screenshot({ path: 'node_modules/.e2e/w2g-new.png' })
    await part.locator('.st-part.new').first().locator('button[aria-label^="not this one"]').click()
    await expect(part.locator('.st-part.new')).toHaveCount(1)
    await part.locator('.st-part.new button', { hasText: 'Use it' }).click()
    await expect.poll(async () => (await looksNow()).keyframes.map((k) => k.made).sort()).toEqual(['this', 'without'])
    await expect(part).toContainText(`One was not made with ${name}`)
    await page.locator('.toast button', { hasText: 'Undo' }).last().click()
    await expect.poll(async () => (await boardNow()).keyframes.map((k) => k.picture)).toEqual([a, b])
    // it goes with a question, and the pictures stay
    await part.locator('.st-part').first().click()
    await page.locator('[data-testid="look-panel"], [data-testid="look-redo-form"]').first().waitFor()
    await barMenu(page, 'Cast', 'Looks')
    await page.locator('.ctx-menu button.item', { hasText: 'Delete the look' }).click()
    await page.locator('.modal button', { hasText: 'Delete' }).click()
    await expect(page.locator('.st-looks .st-member', { hasText: name })).toHaveCount(0)
    expect((await boardNow()).keyframes.map((k) => k.picture)).toEqual([a, b])
  })
})

test('proto05: the menus say why an entry is grey; the board goes on paper; the Bin names the keyframe a picture is used by; and the way back', async ({ page }) => {
  const [a] = await studio(page, 1)
  await page.locator('.st-menus button', { hasText: /^Board$/ }).click()
  await expect(page.locator('.ctx-menu button.item', { hasText: 'Earlier' })).toBeDisabled()
  await expect(page.locator('.ctx-menu button.item', { hasText: 'Earlier' })).toHaveAttribute('title', /pick a keyframe/)
  await page.keyboard.press('Escape')
  await page.locator(`.st-sketch[data-id="${a}"]`).click()
  await page.keyboard.press('k')
  await expect.poll(async () => (await boardNow()).board.order.length).toBe(1)
  await barMenu(page, 'File', 'Board on paper')
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.st-print button.primary').click()])
  expect(file.suggestedFilename()).toMatch(/\.pdf$/)
  await expect(page.locator('.st-print')).toHaveCount(0)
  await page.locator('.st-rooms button', { hasText: 'Bin' }).click()
  await openHome(page, 'imports', 'pictures')
  await page.locator(`[data-testid="bin-grid"] .w-tile[data-id="${a}"]`).click()
  await page.locator('[data-testid="bin-uses"] button', { hasText: 'keyframe 1' }).click()
  await expect(page.locator('.st-board .st-tile.picked')).toHaveCount(1)
  await barMenu(page, 'File', 'Back to today')
  await expect(page.locator('.frame.ui2')).toBeVisible()
  await page.locator('[data-testid="new-version"]').click()
  await expect(page.locator('.frame.st')).toBeVisible()
  await barMenu(page, 'File', 'Back to today')
})
