// D284: renders for a job have an engine of their own — made when one needs it, kept between them, ended when none has for a while.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const made: { dispose: ReturnType<typeof vi.fn>; renderSequence: ReturnType<typeof vi.fn>; renderPasses: ReturnType<typeof vi.fn> }[] = []
vi.mock('./engine', () => ({ StageEngine: class { dispose = vi.fn(); renderSequence = vi.fn(async () => ({ blobs: [], keypoints: [], wholebody: [] })); renderPasses = vi.fn(async () => ({ blobs: {} })); constructor() { made.push(this as never) } } }))
import { ensureHeadless, IDLE_MS } from './headless'
import type { StageDoc } from '../../api/types'
import { useStage } from './stageStore'

const emptyStageDoc = () => ({ id: 'stg_1', objects: [], cameras: [{ id: 'cam_1', name: 'Camera', pos: [0, 1, 5], target: [0, 1, 0], focal_mm: 35, sensor_mm: 36, roll: 0 }], active_camera: 'cam_1', range: { start: 0, end: 5 }, revision: 1 }) as unknown as StageDoc

beforeEach(() => { vi.useFakeTimers(); made.length = 0; useStage.setState({ current: null, passRenderer: null, sequenceRenderer: null, depthRanger: null, plateProjector: null }) })
afterEach(() => { vi.runAllTimers(); vi.useRealTimers() })

it('waits for an open scene, then makes one engine at the first render and ends it when idle', async () => {
  expect(ensureHeadless()).toBe(false)
  const doc = emptyStageDoc()
  useStage.setState({ current: doc, frame: 3 })
  expect(ensureHeadless()).toBe(true)
  expect(made.length).toBe(0)                                                        // nothing is held before a render
  const s = useStage.getState(), cam = doc.cameras[0]
  await s.sequenceRenderer!([], 64, 36, 'depth', doc)
  vi.advanceTimersByTime(IDLE_MS - 1)
  await s.passRenderer!(cam, 64, 36)
  expect(made.length).toBe(1)
  expect(made[0].renderPasses.mock.calls[0][4]).toBe(3)                              // the document at the playhead
  vi.advanceTimersByTime(IDLE_MS - 1); expect(made[0].dispose).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1); expect(made[0].dispose).toHaveBeenCalledTimes(1)
  await s.sequenceRenderer!([], 64, 36, 'depth', doc)
  expect(made.length).toBe(2)
})

it('is not ended under a long render', async () => {
  const doc = emptyStageDoc()
  useStage.setState({ current: doc }); ensureHeadless()
  const s = useStage.getState()
  await s.sequenceRenderer!([], 64, 36, 'depth', doc)
  let done!: () => void
  made[0].renderSequence.mockImplementationOnce(() => new Promise((r) => { done = () => r({ blobs: [], keypoints: [], wholebody: [] }) }))
  const long = s.sequenceRenderer!([], 64, 36, 'depth', doc)
  vi.advanceTimersByTime(IDLE_MS * 5)
  expect(made[0].dispose).not.toHaveBeenCalled()
  done(); await long
})
