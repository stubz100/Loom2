// Shared helpers of the end-to-end smoke and perf runs (D68): the run's environment (set by global-setup.ts), an authenticated API
// helper for arranging and checking state, the app URL, and a `page` fixture that fails a test on any uncaught page error or error toast.
import { test as base, expect, type Locator, type Page } from '@playwright/test'
import { PREVIEW_PORT } from '../playwright.config'

export interface E2EEnv { port: number; enginePort: number; token: string; state: string; project: string; assets: number; variant: 'full' | 'open' }

export const env = (): E2EEnv => {
  const raw = process.env.LOOM2_E2E
  if (!raw) throw new Error('LOOM2_E2E is not set: run through `npm run test:e2e` / `npm run perf` (global-setup.ts)')
  return JSON.parse(raw) as E2EEnv
}

/** D280: the jobs there were when this scenario started. The project is every scenario's, so `api('GET', '/jobs')` leaves them out: "a sketch is
 *  done" or "the i2v job" is then this scenario's, never one an earlier one made. */
let earlier = new Set<string>()

/** The orchestrator's API with the run's token (D67), for arranging state and checking outcomes — never for the action under test. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const e = env()
  const r = await fetch(`http://127.0.0.1:${e.port}${path}`, {
    method, headers: { 'X-Loom-Token': e.token, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${await r.text()}`)
  const out = await r.json()
  if (method === 'GET' && path === '/jobs') out.items = (out.items as { id: string }[]).filter((j) => !earlier.has(j.id))
  return out as T
}

/** The app in a browser: the token and port in the query (shell/tauri.ts discoverBackend), plus deep links (`renderer`, `tool`, `ai`, `asset`). */
export function appUrl(params: Record<string, string> = {}): string {
  const e = env()
  return `http://127.0.0.1:${PREVIEW_PORT}/?${new URLSearchParams({ token: e.token, port: String(e.port), ...params })}`
}

/** Per page: what went wrong while it ran (page errors, console errors, failed requests, HTTP ≥ 400) — attached to a failed
 *  `openShell`, so a CI failure says why the app did not come up (2026-10-11: a bare "`.frame` not visible" could not be explained). */
const DIAG = new WeakMap<Page, string[]>()
export const diagnostics = (page: Page): string[] => (DIAG.get(page) ?? []).slice(-40)

/** The centre of an element in page coordinates (for mouse gestures). */
export async function centre(l: Locator): Promise<{ x: number; y: number }> {
  await l.scrollIntoViewIfNeeded()
  const b = await l.boundingBox()
  if (!b) throw new Error('element has no box')
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

/** Right-click `target` and choose the context-menu entry labelled exactly `label` (with the mouse, as the author works: D32). */
export async function contextChoose(page: Page, target: Locator, label: string): Promise<void> {
  await target.click({ button: 'right' })
  const item = page.locator('.ctx-menu button.item').filter({ has: page.locator('.lbl', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) })
  await expect(item).toBeEnabled()
  await item.click()
}

/** … and an entry of one of its submenus. */
export async function contextSub(page: Page, target: Locator, menu: string, label: string): Promise<void> {
  await target.click({ button: 'right' })
  await page.locator('.ctx-menu .item.sub').filter({ has: page.locator('.lbl', { hasText: menu }) }).first().hover()
  const item = page.locator('.ctx-menu .ctx-menu button.item').filter({ has: page.locator('.lbl', { hasText: label }) }).first()
  await expect(item).toBeEnabled()
  await item.click()
}

/** A wait until the first `n` visible thumbnails of `sel` have decoded (naturalWidth > 0). */
export async function thumbsLoaded(page: Page, n: number, sel = '[data-testid="bin-grid"] .w-tile img'): Promise<number> {
  const handle = await page.waitForFunction(([want, q]) => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>(q)].slice(0, want)
    return imgs.length >= Math.min(want, 1) && imgs.every((i) => i.complete && i.naturalWidth > 0) ? imgs.length : 0
  }, [n, sel] as const)
  return (await handle.jsonValue()) as number
}

/** B2a (D159): the shell at a place — `bin`, `world/…`, `shots/…`, `episode` — once the project is open. */
export async function openShell(page: Page, place = 'world', params: Record<string, string> = {}): Promise<void> {
  try {
    await page.goto(`${appUrl(params)}#${place}`)
    await expect(page.locator('.frame.ui2')).toBeVisible()
    await page.waitForFunction(() => !!(window as unknown as { __loom2Session?: { getState: () => { project?: { open?: boolean } } } }).__loom2Session?.getState().project?.open)
  } catch (e) {
    const body = (await page.locator('body').innerText({ timeout: 2000 }).catch(() => '(no body)')).slice(0, 600)
    throw new Error(`${(e as Error).message}\n--- page diagnostics ---\n${diagnostics(page).join('\n') || '(none)'}\n--- page text ---\n${body}`)
  }
}
/** The tiles of the Bin layer's grid. */
export const binTiles = (page: Page) => page.locator('[data-testid="bin-grid"] .w-tile')
/** A home of the Bin's tree opened, its parents unfolded (`imports`, `world/sketches`, `world/character/<id>/v1` …). */
export async function openHome(page: Page, path: string, kind?: 'pictures' | 'clips' | 'audio' | 'models'): Promise<void> {
  const parts = path.split('/')
  for (let i = 1; i < parts.length; i++) {
    const chev = page.locator(`[data-testid="bin-tree"] .b-node[data-path="${parts.slice(0, i).join('/')}"] > .b-chev[aria-label="Unfold"]`)
    if (await chev.count()) await chev.click()
  }
  await page.locator(`[data-testid="bin-tree"] .b-node[data-path="${path}"] .b-open`).click()
  await expect(page.locator('[data-testid="bin-grid"] .w-path')).not.toHaveText('bin/')
  await expect(page.locator('[data-testid="bin-count"]')).toBeVisible()
  if (kind) {                                                                         // the kind chips filter on the server: wait for the read
    await page.locator('[data-testid="bin-grid"] .w-chips button', { hasText: kind }).click()
    await expect(page.locator('[data-testid="bin-grid"] .w-chips button.active')).toHaveText(kind)
    await expect(page.locator('[data-testid="bin-count"]')).toBeVisible()
  }
}

/** D280: the jobs the scenario before left are finished before this one starts — a run it did not wait for queues its next job seconds into the
 *  next scenario, which then counts it or takes it for its own. Idle at the first look costs one read; after a busy one the queue has to stay
 *  idle a moment (a run queues its next as the last ends). Twenty seconds at most, and what was still there is said. */
async function settled(): Promise<void> {
  earlier = new Set()
  type J = { id: string; kind: string; status: string }
  let all: J[] = []
  const busy = async () => { all = (await api<{ items: J[] }>('GET', '/jobs')).items; return all.filter((j) => j.status === 'queued' || j.status === 'running') }
  const first = await busy()
  if (!first.length) { earlier = new Set(all.map((j) => j.id)); return }
  const t0 = Date.now()
  let left = first, idle = 0
  while (idle < 4 && Date.now() - t0 < 20_000) {
    await new Promise((r) => setTimeout(r, 200))
    left = await busy(); idle = left.length ? 0 : idle + 1
  }
  earlier = new Set(all.map((j) => j.id))
  console.log(`[e2e] the scenario before left ${first.map((j) => `${j.kind} ${j.status}`).join(', ')}: waited ${((Date.now() - t0) / 1000).toFixed(1)} s${left.length ? `, ${left.length} still there` : ''}`)
}

export const test = base.extend<{ page: Page }>({
  page: async ({ page }, run) => {
    await settled()
    const errors: string[] = []
    const diag: string[] = []
    DIAG.set(page, diag)
    page.on('pageerror', (e) => { errors.push(`pageerror: ${e.message}`); diag.push(`pageerror: ${e.message}`) })
    page.on('console', (m) => { if (m.type() === 'error') diag.push(`console: ${m.text().slice(0, 300)}`) })
    page.on('requestfailed', (r) => diag.push(`request failed: ${r.url()} — ${r.failure()?.errorText ?? '?'}`))
    page.on('response', (r) => { if (r.status() >= 400) diag.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`) })
    await run(page)
    const toasts = await page.locator('.toast.error').allTextContents().catch(() => [])
    errors.push(...toasts.map((t) => `error toast: ${t}`))
    expect(errors, 'page errors / error toasts during the test').toEqual([])
  },
})
export { expect }
