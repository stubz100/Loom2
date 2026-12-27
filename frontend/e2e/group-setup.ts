// A group's setup (playwright.groups.config.ts): the single run's own, and at its end the two servers' logs kept per group — global-setup.ts
// keeps one copy for a run, which the groups would write over each other.
import { cpSync } from 'node:fs'
import { join } from 'node:path'
import type { FullConfig } from '@playwright/test'
import globalSetup from './global-setup'

export default async function groupSetup(config: FullConfig): Promise<() => Promise<void>> {
  const teardown = await globalSetup(config)
  return async () => {
    try { cpSync(join((JSON.parse(process.env.LOOM2_E2E!) as { state: string }).state, 'logs'), `node_modules/.e2e/groups/${process.env.LOOM2_E2E_GROUP}-logs`, { recursive: true }) } catch { /* none */ }
    await teardown()
  }
}
