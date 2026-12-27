// D280 (F1): a read Windows refused is asked again; a command never is; a read that stays lost is said once and stays.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchRead, http, onLostRead, READ_AGAIN_MS, setBackend, unwrap } from './client'

const refused = () => new TypeError('Failed to fetch')
const lost = vi.fn()
beforeEach(() => { vi.useFakeTimers(); lost.mockClear(); onLostRead(lost); setBackend({ host: '127.0.0.1', port: 8766, token: 't' }) })
afterEach(() => { vi.useRealTimers(); onLostRead(null); vi.unstubAllGlobals() })
const stub = (...answers: (() => Response)[]) => {
  const f = vi.fn(async () => { const a = answers.shift(); if (!a) throw refused(); return a() })
  vi.stubGlobal('fetch', f)
  return f
}
const no = (): Response => { throw refused() }

describe('fetchRead', () => {
  it('asks a refused read again, through the typed client too, and says nothing', async () => {
    const f = stub(no, () => Response.json({ variant: 'full' }))
    const r = unwrap(http.GET('/health'))
    await vi.advanceTimersByTimeAsync(READ_AGAIN_MS[0])
    expect(await r).toMatchObject({ variant: 'full' })
    expect(f).toHaveBeenCalledTimes(2)
    expect(lost).not.toHaveBeenCalled()
  })
  it('gives up after its tries, says so and fails as before', async () => {
    const f = stub()
    const r = fetchRead('http://127.0.0.1:8766/health').catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(5000)
    expect(await r).toBe('Failed to fetch')
    expect(f).toHaveBeenCalledTimes(1 + READ_AGAIN_MS.length)
    expect(lost).toHaveBeenCalledTimes(1)
  })
  it('never sends a command twice', async () => {
    const f = stub()
    await expect(http.POST('/queue/pause' as never, {} as never)).rejects.toThrow('Failed to fetch')
    await expect(fetchRead('http://127.0.0.1:8766/blobs/x', { method: 'PUT' })).rejects.toThrow('Failed to fetch')
    expect(f).toHaveBeenCalledTimes(2)
    expect(lost).not.toHaveBeenCalled()
  })
  it('takes any answer as the answer, and leaves a read the app gave up alone', async () => {
    const f = stub(() => new Response('gone', { status: 404 }))
    expect((await fetchRead('http://127.0.0.1:8766/assets/x')).status).toBe(404)
    const c = new AbortController(); c.abort()
    await expect(fetchRead('http://127.0.0.1:8766/assets/x', { signal: c.signal })).rejects.toThrow()
    expect(f).toHaveBeenCalledTimes(2)
    expect(lost).not.toHaveBeenCalled()
  })
})
