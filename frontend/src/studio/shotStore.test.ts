// proto05 wave 4d (D304): one Undo for a shot — its times and its clay go back in the order they were changed, also when it is pressed twice while
// the server is still moving the keys along with the times.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../api/client'
import type { StageDoc } from '../api/types'
import { useStage } from '../suites/stage/stageStore'
import { canStep, clayOpen, sendTimes, setTime, shotOf, step, useShots, type BoardShot, type ShotsView } from './shotStore'
import { moved } from './shotTime'
import { useStudio } from './studioStore'

const time = { fps: 24, frames: 96, moments: [{ keyframe: 'a', frame: 0, strength: null }, { keyframe: 'b', frame: 48, strength: null }] }
const shot = (p: Partial<BoardShot> = {}) => ({ id: 's1', name: 'Shot 1', revision: 1, fixed: false, scene: 'st1', scene_revision: 0, time, takes: 0, clip: null, graph: null, ...p }) as unknown as BoardShot
const doc = (p: Partial<StageDoc> = {}) => ({ id: 'st1', name: '', revision: 0, purpose: 'stage', objects: [], cameras: [], active_camera: null, range: { start: 0, end: 95 }, size: { w: 1920, h: 1080, fps: 24 }, keyframes: { camera: {}, objects: {} }, tracks: {}, sketch: [], ...p }) as unknown as StageDoc

describe('one history of the times and the clay', () => {
  let its: BoardShot, scene: StageDoc, wait: Promise<void>[]
  const moment = () => shotOf('s1')!.time.moments[1].frame, clay = () => useStage.getState().current!.name
  const rename = (name: string) => useStage.getState().apply((d) => ({ ...d, name: d.name + name }), 'named')
  const settled = async () => { await vi.waitFor(async () => { await sendTimes(); await useStage.getState().flush(); expect(scene.name).toBe(clay()); expect(its.time.moments[1].frame).toBe(moment()) }) }
  beforeEach(() => {
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' }); its = shot(); scene = doc(); wait = []
    useStudio.setState({ room: 'shot' }); useShots.setState({ id: 's1', shows: 'clay', beginning: false, was: {}, view: { shots: [its], off: [], pictures: {}, clays: {} } as unknown as ShotsView })
    useStage.setState({ current: scene, undo: [], redo: [] })
    vi.stubGlobal('fetch', vi.fn(async (r: Request) => {
      const url = new URL(r.url).pathname, body = r.method === 'GET' ? null : await r.clone().json()
      const say = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (url === '/stages/st1' && r.method === 'PUT') { scene = { ...body, revision: scene.revision + 1 }; return say(scene) }
      if (url === '/stages/st1') return say(scene)
      if (url === '/board/shots/s1') { await wait.shift(); its = { ...its, revision: its.revision + 1, time: body.time }; scene = { ...scene, revision: scene.revision + 1 }; return say({ shot: its, view: { shots: [its], off: [], pictures: {}, clays: {} } }) }
      return say({ items: [] })
    }))
  })
  afterEach(() => { vi.unstubAllGlobals(); useStage.setState({ current: null, undo: [], redo: [] }); useShots.setState({ view: null, id: null, was: {} }); useStudio.setState({ room: 'storyboard' }) })

  it('goes back through both in the order they were changed, and forth again', async () => {
    expect([clayOpen(), canStep('back')]).toEqual([true, false])
    rename('a'); setTime(shotOf('s1')!, moved(time, 'b', 60), true); await settled(); rename('b'); await settled()
    expect([clay(), moment()]).toEqual(['ab', 60])
    const seen: [string, number][] = []
    for (let i = 0; i < 3; i++) { step('back'); await settled(); seen.push([clay(), moment()]) }
    expect(seen).toEqual([['a', 60], ['a', 48], ['', 48]])
    expect([canStep('back'), canStep('on')]).toEqual([false, true])
    for (let i = 0; i < 3; i++) { step('on'); await settled(); seen.push([clay(), moment()]) }
    expect(seen.slice(3)).toEqual([['a', 48], ['a', 60], ['ab', 60]])
  })
  it('a second press while the times are on their way is not lost', async () => {
    rename('a'); setTime(shotOf('s1')!, moved(time, 'b', 60), true); await settled()
    let go = () => {}
    wait = [new Promise<void>((r) => { go = r })]
    step('back'); step('back')
    await Promise.resolve()
    expect([clay(), moment()]).toEqual(['a', 48])                                            // the times are back at once; the clay's step waits for them
    go()
    await vi.waitFor(() => expect(clay()).toBe(''))
    await settled()
    expect([clay(), moment(), canStep('back')]).toEqual(['', 48, false])
  })
  it('something else changed ends what could be done again', async () => {
    setTime(shotOf('s1')!, moved(time, 'b', 60), true); await settled(); step('back'); await settled()
    expect(canStep('on')).toBe(true)
    rename('a')
    expect(canStep('on')).toBe(false)
  })
})

describe('playing a shot', () => {
  const now = () => { const { playing, way, frame, pace } = useShots.getState(); return [playing, way, frame, pace] }
  beforeEach(() => { useStudio.setState({ room: 'shot' }); useShots.setState({ id: 's1', frame: 20, playing: false, way: 1, pace: 1, view: { shots: [shot()], off: [], pictures: {}, clays: {} } as unknown as ShotsView }) })
  afterEach(() => { useShots.setState({ view: null, id: null, frame: 0, playing: false, way: 1, pace: 1 }); useStudio.setState({ room: 'storyboard' }) })
  it('the same button stops it, either button turns it on, and backwards turns round what goes forwards', async () => {
    const { play } = await import('./shotCommands')
    play(); expect(now()).toEqual([true, 1, 20, 1])
    play(-1); expect(now()).toEqual([true, -1, 20, 1])
    play(-1); expect(now()).toEqual([false, -1, 20, 1])
    play(-1); play(); expect(now()[0]).toBe(false)                                                                // Space stops whatever plays
    play(); expect(now()).toEqual([true, 1, 20, 1])
  })
  it('a speed is set while it plays, and stays for the next time', async () => {
    const { command } = await import('../frame/commands'); const { play } = await import('./shotCommands')
    play(); command('studio.shot.pace.quarter')!.run(); play(); play(-1)
    expect(now()).toEqual([true, -1, 20, 0.25])
  })
})
