// Rig runs (D267 F3 …): the app on the e2e build driven in Edge against a rig's own orchestrator and the real engine — no global setup
// (the rig's driver starts the orchestrator on its scratch project and sets LOOM2_E2E). Never part of `npm run test:e2e`.
import { defineConfig } from '@playwright/test'
import { edgeUse, previewServer } from './playwright.config'

export default defineConfig({
  testDir: './e2e/rigs', testMatch: '*.rig.ts', outputDir: './node_modules/.e2e/rigs', workers: 1, retries: 0,
  timeout: 3 * 3600_000, expect: { timeout: 30_000 }, reporter: 'list',
  // RIG_CPU: only pictures of the screens are wanted, so the browser draws on the processor and leaves the card alone (rule 10)
  use: { ...edgeUse, launchOptions: { args: [...edgeUse.launchOptions.args, ...(process.env.RIG_CPU ? ['--use-angle=swiftshader'] : [])] }, actionTimeout: 120_000, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  // RIG_DIST: another build of the app, when two are compared (scripts/s2_same_rig.py)
  webServer: process.env.RIG_DIST ? { ...previewServer, command: previewServer.command.replace('dist-e2e', `"${process.env.RIG_DIST}"`) } : previewServer,
})
