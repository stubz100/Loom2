// The browser scenarios in groups side by side (scripts/tests_fast.py browser): each group is one Playwright run with an orchestrator, fake
// engine and project of its own (e2e/global-setup.ts, as in the single run); the script starts the one preview server they share. The groups
// draw on the processor: headless Edge otherwise takes the graphics card, and two browsers side by side on it would break D97.
import { defineConfig } from '@playwright/test'
import base, { edgeUse } from './playwright.config'

export default defineConfig({
  ...base,
  globalSetup: './e2e/group-setup.ts',
  outputDir: `./node_modules/.e2e/groups/${process.env.LOOM2_E2E_GROUP ?? 'list'}`,
  use: { ...base.use, launchOptions: { args: [...edgeUse.launchOptions.args, '--use-angle=swiftshader'] } },
  webServer: undefined,
})
