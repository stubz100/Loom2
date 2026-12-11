// The open stage read again after a server-side change (a thing renamed, a set rebuilt): unlike open(), the selection and the frame stay
// where what they name is still there — the things scenario lost the set's selection (and its Make the things ▶) on every rename.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import type { StageDoc } from '../../api/types'
import { useSession } from '../../store/session'
import { useStage } from './stageStore'

const B = { host: '127.0.0.1', port: 8766, token: 't' }
const doc = (objects: string[], cameras: string[], name = 'Picture set') => ({
  id: 'stg_1', name: 'Stage', purpose: 'stage', revision: 2, range: { start: 0, end: 120 }, passes: [],
  objects: objects.map((id) => ({ id, kind: 'set', preset: 'image', name, things: [] })), cameras: cameras.map((id) => ({ id, name: id })),
}) as unknown as StageDoc
let served: StageDoc

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(String(input), init)
    const url = new URL(req.url)
    if (req.method === 'GET' && url.pathname === '/stages/stg_1') return Response.json(served)
    return new Response('not stubbed', { status: 500 })
  }))
  setBackend(B)
  useSession.setState({ backend: B, toast: vi.fn() as never })
  useStage.setState({ refreshShotPreview: vi.fn(async () => undefined) as never })
})
afterEach(() => vi.unstubAllGlobals())

describe('the stage reload', () => {
  it('keeps the selection and the frame where they still are; drops what the server took away; the undo starts afresh', async () => {
    const before = doc(['set_1', 'obj_2'], ['cam_1', 'cam_2'])
    useStage.setState({ current: before, stages: [before], selected: 'set_1', selectedCamera: null, frame: 40, undo: [before], redo: [] })
    served = doc(['set_1', 'obj_2'], ['cam_1', 'cam_2'], 'Wooden crate set')
    await useStage.getState().reload()
    expect(useStage.getState().current?.objects[0].name).toBe('Wooden crate set')
    expect(useStage.getState().selected).toBe('set_1')
    expect(useStage.getState().frame).toBe(40)
    expect(useStage.getState().undo).toEqual([])
    expect(useStage.getState().stages[0].objects[0].name).toBe('Wooden crate set')

    useStage.setState({ selected: 'obj_2', selectedCamera: null })
    served = doc(['set_1'], ['cam_1'])                                              // the server removed it: no longer selected
    await useStage.getState().reload()
    expect(useStage.getState().selected).toBeNull()

    useStage.setState({ selected: null, selectedCamera: 'cam_1' })
    await useStage.getState().reload()
    expect(useStage.getState().selectedCamera).toBe('cam_1')
  })
})
