// PO6 (F10, proto02 08 §7.18): the shot's colour — *Grade the shot* makes the Colour adjustment layer at the top with Lumetri Color on it
// (picked; picked where it already is), *Match to* lists the shots the server offers and posts the match onto the Colour layer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import { useSession } from '../../store/session'
import { COLOUR_LAYER, useComposition } from './compositionStore'

const FINAL = { id: 'fin_1', name: 'Shot', rate: 16, frames: 8, size: { w: 832, h: 480 }, layers: [], assembled_at: 'now', revision: 3 }
const comp = { final_id: 'fin_1', revision: 0, stale: false, clip_id: null, rendered_revision: null, layers: [], stack: [] }
const sw = (adjustment: boolean) => ({ video: true, solo: false, locked: false, adjustment })
let layers: { id: number; index: number; name: string; blendMode: string; trackMatte: null; parent: null; in: number; out: number; start: number; switches: Record<string, unknown> }[] = []
const posted: { url: string; body: Record<string, unknown> }[] = []
const json = (x: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } }))

async function fakeFetch(input: RequestInfo | URL): Promise<Response> {
  const req = input instanceof Request ? input : new Request(String(input))
  const url = req.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]
  if (req.method === 'POST') {
    const body = JSON.parse((await req.text()) || '{}') as Record<string, unknown>
    posted.push({ url, body })
    if (url.endsWith('/composition/layer')) {                                    // on top: the others move down
      layers = [{ id: 9, index: 1, name: String(body.name), blendMode: 'normal', trackMatte: null, parent: null, in: 0, out: 1, start: 0, switches: sw(true) }, ...layers.map((l) => ({ ...l, index: l.index + 1 }))]
      return json({ result: 9, composition: comp })
    }
    if (url.endsWith('/composition/match')) return body.shot_id === 'sht_bad' ? json({ detail: 'that shot has no Post and no clip to match to' }, 422) : json({ result: { 'red/redGamma': 1.2 }, composition: comp })
    return json({ result: null, composition: comp })
  }
  if (url.endsWith('/finals/fin_1')) return json(FINAL)
  if (url.endsWith('/finals/fin_1/composition')) return json(comp)
  if (url.endsWith('/composition/layers')) return json({ items: layers })
  if (url.endsWith('/composition/match')) return json({ items: [{ shot_id: 'sht_quay', name: 'Quay', source: 'post' }, { shot_id: 'sht_gate', name: 'Gate', source: 'clip' }] })
  if (url.includes('/composition/layers/')) return json({ properties: [] })
  if (url.includes('/composition/frame')) return Promise.resolve(new Response(new Uint8Array([1, 2, 3]), { status: 200 }))
  return json({ items: [] })
}

describe('PO6: the shot grade and the match', () => {
  beforeEach(async () => {
    posted.length = 0
    layers = [{ id: 1, index: 1, name: 'Draft', blendMode: 'normal', trackMatte: null, parent: null, in: 0, out: 1, start: 0, switches: sw(false) }]
    vi.stubGlobal('fetch', vi.fn(fakeFetch))
    Object.assign(URL, { createObjectURL: vi.fn(() => `blob:${Math.random()}`), revokeObjectURL: vi.fn() })
    setBackend({ host: '127.0.0.1', port: 1, token: 't' } as never)
    useSession.setState({ jobs: {} } as never)
    useComposition.setState({ finalId: null, final: null, comp: null, frame: 0, shown: null, filled: 0, playing: false, selected: 1, layers: [], matchShots: [] })
    await useComposition.getState().open('fin_1')
    await vi.waitFor(() => expect(useComposition.getState().layers.length).toBe(1))
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('makes the Colour layer at the top with Lumetri Color, and picks the one there the next time', async () => {
    const s = useComposition.getState()
    expect(s.colourLayer()).toBeNull()
    expect(await s.gradeShot()).toBe(true)
    const add = posted.find((p) => p.url.endsWith('/composition/layer'))!
    expect(add.body).toEqual({ kind: 'adjustment', name: COLOUR_LAYER })         // nothing picked: no `above`, the top of the stack
    expect(posted.find((p) => p.url.endsWith('/composition/command'))!.body).toEqual({ id: 'effect.apply', params: { effect: 'Lumetri Color', layers: [9] } })
    await vi.waitFor(() => expect(useComposition.getState().colourLayer()?.id).toBe(9))
    expect(useComposition.getState().selected).toBe(9)
    expect(useComposition.getState().editorTab).toBe('effects')
    posted.length = 0
    useComposition.getState().select(1)
    expect(await useComposition.getState().gradeShot()).toBe(true)              // there already: picked, nothing made
    expect(posted).toEqual([])
    expect(useComposition.getState().selected).toBe(9)
  })

  it('lists the shots offered and matches the Colour layer to one; a refusal is said', async () => {
    const s = useComposition.getState()
    expect(await s.matchTo('sht_quay')).toBe(false)                             // no Colour layer yet: nothing sent
    expect(posted).toEqual([])
    await s.gradeShot()
    await vi.waitFor(() => expect(useComposition.getState().colourLayer()).not.toBeNull())
    await useComposition.getState().loadMatchShots()
    expect(useComposition.getState().matchShots.map((m) => m.name)).toEqual(['Quay', 'Gate'])
    const toast = vi.spyOn(useSession.getState(), 'toast')
    expect(await useComposition.getState().matchTo('sht_quay')).toBe(true)
    expect(posted.at(-1)).toEqual({ url: '/finals/fin_1/composition/match', body: { layer: 9, shot_id: 'sht_quay' } })
    expect(toast).toHaveBeenLastCalledWith('Matched to Quay: Levels on the Colour layer', 'info')
    expect(await useComposition.getState().matchTo('sht_bad')).toBe(false)
    expect(toast).toHaveBeenLastCalledWith('Match: that shot has no Post and no clip to match to', 'error')
  })
})
