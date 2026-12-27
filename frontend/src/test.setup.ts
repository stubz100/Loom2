// D280 (F4): the app loads some of its parts on demand (store/records.ts and others). A test file that ends while one is still on its way made
// Vitest report an unhandled error (EnvironmentTeardownError, in 20 of 51 runs under load): every file waits for what it began to load.
import { afterAll, vi } from 'vitest'

afterAll(() => vi.dynamicImportSettled())
