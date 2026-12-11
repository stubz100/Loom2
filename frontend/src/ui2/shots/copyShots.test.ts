// RS7d (D225, proto02 08 §7.21): *Copy to other shots…* — the command opens the sheet on the shot right-clicked (else the shot open), the
// Draft tick only when that shot has a Draft graph; Copy posts the shots ticked and the ticks, keeps the report per shot and reloads the
// shots; a refusal is kept to show; nothing is sent with no shot ticked or nothing to copy.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import { command, isEnabled } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { forShot, useCopyShots } from './copyShots'

const posted: { url: string; body: Record<string, unknown> }[] = []
const json = (x: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } }))
const shot = (id: string, name: string, draft: string | null) => ({ id, name, current: 'v1', versions: [{ id: 'v1', state: 'open', draft_graph_id: draft }] })

async function fakeFetch(input: RequestInfo | URL): Promise<Response> {
  const req = input instanceof Request ? input : new Request(String(input))
  const url = req.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
  if (req.method === 'POST' && url.endsWith('/copy')) {
    const body = JSON.parse((await req.text()) || '{}') as Record<string, unknown>
    posted.push({ url, body })
    if (url.includes('sht_bad')) return json({ detail: 'Bad has no Post to copy' }, 422)
    return json({ items: [{ shot_id: 'sht_quay', name: 'Quay', copied: ['the Draft graph from Gate: 12 nodes, none made yet'], listed: ['Man: not in this shot'], skipped: null, post_made: false },
                          { shot_id: 'sht_pier', name: 'Pier', copied: [], listed: [], skipped: 'no Post and no take in use to make one from', post_made: false }] })
  }
  return json({ items: [] })
}

describe('RS7d: Copy to other shots', () => {
  beforeEach(() => {
    posted.length = 0
    vi.stubGlobal('fetch', vi.fn(fakeFetch))
    setBackend({ host: '127.0.0.1', port: 1, token: 't' } as never)
    useSession.setState({ project: { open: true } } as never)
    useStory.setState({ shots: [shot('sht_gate', 'Gate', 'grf_a'), shot('sht_quay', 'Quay', null), shot('sht_pier', 'Pier', null), shot('sht_bad', 'Bad', null)], shotId: 'sht_quay',
                        loadShots: vi.fn(async () => undefined) } as never)
    useCopyShots.setState({ from: null, picks: [], report: null, error: null, busy: false })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('opens on the shot right-clicked, else the shot open; the Draft tick follows its graph', () => {
    const c = command('shots.copy')!
    expect(c.placement).toContain('context')
    forShot('sht_gate')(() => c.run())
    expect(useCopyShots.getState()).toMatchObject({ from: 'sht_gate', draft: true, post: true, picks: [] })
    useCopyShots.setState({ from: null })
    c.run()                                                                     // no menu entry: the shot open
    expect(useCopyShots.getState()).toMatchObject({ from: 'sht_quay', draft: false })
    useSession.setState({ project: null } as never)
    expect(isEnabled(c)).toBe(false)
  })

  it('posts the shots ticked with the ticks and keeps the report', async () => {
    const s = useCopyShots.getState()
    s.open('sht_gate')
    expect(await useCopyShots.getState().copy()).toBe(false)                   // nothing ticked: nothing sent
    expect(posted).toHaveLength(0)
    s.toggle('sht_quay'); s.toggle('sht_pier'); s.toggle('sht_pier'); s.toggle('sht_pier')
    s.setPost(false)
    expect(await useCopyShots.getState().copy()).toBe(true)
    expect(posted).toEqual([{ url: '/story/shots/sht_gate/copy', body: { to: ['sht_quay', 'sht_pier'], draft: true, post: false } }])
    const rep = useCopyShots.getState().report!
    expect(rep.map((x) => x.skipped)).toEqual([null, 'no Post and no take in use to make one from'])
    expect(useStory.getState().loadShots).toHaveBeenCalled()
  })

  it('keeps a refusal to show, and sends nothing with nothing to copy', async () => {
    const s = useCopyShots.getState()
    s.open('sht_bad'); s.toggle('sht_gate')
    expect(await useCopyShots.getState().copy()).toBe(false)
    expect(useCopyShots.getState().error).toBe('Bad has no Post to copy')
    s.setPost(false)                                                             // no Draft graph, no Post: nothing to copy
    expect(await useCopyShots.getState().copy()).toBe(false)
    expect(posted).toHaveLength(1)
  })
})
