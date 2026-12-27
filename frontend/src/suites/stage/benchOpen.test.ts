// D270, found 2026-12-27: a place's bench asked for while it is open. The server moves its picture's camera as a revision of its own; the screen's
// saves go before it or after it with that revision — an older copy put the old camera back, a refused one would lose the edit.
import { afterEach, expect, it, vi } from 'vitest'
import { http, setBackend } from '../../api/client'
import type { StageDoc } from '../../api/types'
import { useStage } from './stageStore'

const cam = (z: number) => ({ id: 'cam_1', name: "The picture's camera", pos: [0.3, 1.6, z], target: [0, 1.3, -3], focal_mm: 24 })
const doc = (revision: number, z: number) => ({ id: 'stg_1', name: 'Bench', revision, purpose: 'bench', bound: { profile_id: 'prf_1', version: 'v1' }, objects: [], cameras: [cam(z)], active_camera: 'cam_1',
  keyframes: [], tracks: {}, passes: [], length: 120, size: { w: 1920, h: 1080, fps: 24 } }) as unknown as StageDoc
const reply = (data: unknown) => ({ data, response: new Response('{}', { status: 200 }) })

afterEach(() => { vi.restoreAllMocks(); useStage.setState({ current: null }) })

it('a save made while the bench is asked for waits, and carries the moved camera and its revision', async () => {
  setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
  useStage.setState({ current: doc(4, 2) })
  const order: string[] = []
  let answer: () => void = () => undefined
  const asked = new Promise<void>((r) => { answer = r })
  vi.spyOn(http, 'POST').mockImplementation((async (url: string) => { if (url !== '/stages/bench') return reply({}); order.push('bench'); await asked; return reply({ stage: doc(5, 3.5944), made: true }) }) as never)
  vi.spyOn(http, 'GET').mockImplementation((async (url: string) => reply(url === '/stages/{st_id}' ? doc(6, 3.5944) : { items: [] })) as never)
  const puts: StageDoc[] = []
  vi.spyOn(http, 'PUT').mockImplementation((async (_url: string, o: { body: StageDoc }) => { order.push('save'); puts.push(structuredClone(o.body)); return reply(doc(6, 3.5944)) }) as never)
  const open = useStage.getState().openBench('prf_1', 'v1', 'world')
  await vi.waitFor(() => expect(order).toEqual(['bench']))
  const saved = useStage.getState().rename('Bench, renamed')                 // an edit of the open bench, saved at once
  await new Promise((r) => setTimeout(r, 30))
  expect(order).toEqual(['bench'])                                           // not beside it
  answer()
  await Promise.all([open, saved])
  expect(order).toEqual(['bench', 'save'])
  expect([puts[0].name, puts[0].revision, puts[0].cameras[0].pos[2]]).toEqual(['Bench, renamed', 5, 3.5944])
})
