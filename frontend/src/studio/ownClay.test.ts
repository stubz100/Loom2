// D300: a keyframe's own clay — which side shows, how the picture lies over it, and the menus over the 3D view in the new version's words.
import { beforeAll, describe, expect, it } from 'vitest'
import type { MenuItem } from '../frame/commands'
import { framingHeight } from './framing'
import { framedBox } from './ownClay'
import { sideNow } from './studioStore'

describe('the side that shows', () => {
  const at = { room: 'storyboard', view: 'picture', opened: { picture: 'p', keyframe: 'k' }, side: 'clay' } as const
  it('is the picture wherever no keyframe is open', () => {
    expect(sideNow(at)).toBe('clay')
    expect(sideNow({ ...at, opened: { picture: 'p', keyframe: null } })).toBe('picture')
    expect(sideNow({ ...at, view: 'board' })).toBe('picture')
    expect(sideNow({ ...at, room: 'bin' })).toBe('picture')
  })
})

describe('a clay that is left', () => {
  it('is saved first, also a change of a moment ago, before what depends on it is asked', async () => {
    const { hold, left, letGo } = await import('./ownClay'), { useStage } = await import('../suites/stage/stageStore'), was = useStage.getState(), said: string[] = []
    useStage.setState({ open: async (id) => { useStage.setState({ current: id ? ({ id, size: { w: 1280, h: 720, fps: 24 } } as never) : null }) }, flush: async () => { said.push(`saved ${useStage.getState().current?.id}`) } })
    await hold('stg_x'); await left(); said.push('asked')
    expect(said).toEqual(['saved stg_x', 'asked'])
    await letGo(); await left()
    expect(said).toHaveLength(2)                                                                      // nothing of it is open any more
    useStage.setState(was, true)
  })
})

describe('the openpose over the clay', () => {
  it('lies where it was put last, and over the picture only while one looks through the camera', async () => {
    const { posesNow, posesOn, showPoses, useOwnClay } = await import('./ownClay'), { useStage } = await import('../suites/stage/stageStore'), was = useStage.getState().view
    const now = () => { const s = useOwnClay.getState(); return [posesNow(s), s.posesHow, useStage.getState().view] }
    useStage.setState({ view: 'free' })
    expect(now()).toEqual([null, 'clay', 'free'])
    showPoses(true); expect(now()).toEqual(['over', 'clay', 'free'])
    showPoses(true, 'alone'); expect(now()).toEqual(['alone', 'alone', 'free'])
    showPoses(true, 'picture'); expect(now()).toEqual(['over', 'picture', 'camera'])
    showPoses(false); showPoses(true); expect(now()).toEqual(['over', 'picture', 'camera'])
    useStage.setState({ view: 'free' }); showPoses(true, 'clip'); expect(now()).toEqual(['over', 'clip', 'camera'])      // S3b: over the shot's clip …
    expect([posesOn('clip', true), posesOn('clip', false), posesOn('alone', false)]).toEqual(['clip', 'clay', 'alone'])      // … only while there is one
    useStage.setState({ view: 'free' }); expect(now()).toEqual(['over', 'clay', 'free'])
    showPoses(false); useStage.setState({ view: was })
  })
})

describe('the picture over the clay', () => {
  it('covers it when the framing is the whole picture of that shape', () => {
    expect(framedBox({ x: 0, y: 0, width: 1 }, 1600, 900, 16 / 9)).toEqual({ left: -0, top: -0, width: 100, height: expect.closeTo(100, 6) })
  })
  it('shows just what the framing shows, whatever shape the picture has', () => {
    const f = { x: 0.25, y: 0.1, width: 0.5 }, w = 1000, h = 1400, a = 16 / 9, b = framedBox(f, w, h, a)
    const seen = (u: number, v: number) => [b.left + u * b.width, b.top + v * b.height]                // a point of the picture, in per cent of the camera's
    expect(seen(f.x, f.y)).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6)])
    expect(seen(f.x + f.width, f.y + framingHeight(f.width, w, h, a))).toEqual([expect.closeTo(100, 6), expect.closeTo(100, 6)])
    expect((b.width * a) / b.height).toBeCloseTo(w / h, 6)                                            // not stretched
  })
})

describe('the Clay menu', () => {
  let menus: typeof import('./menus'), commands: typeof import('../frame/commands'), retired: (s: string) => string[]
  const flat = (items: MenuItem[]): MenuItem[] => items.flatMap((i) => ('items' in i ? [i, ...flat(i.items)] : [i]))
  const words = (items: MenuItem[]) => flat(items).flatMap((i) => ('sep' in i || 'heading' in i ? [] : ['cmd' in i ? i.label ?? commands.command(i.cmd)?.label ?? `gone: ${i.cmd}` : i.label]))
  beforeAll(async () => {
    menus = await import('./menus'); commands = await import('../frame/commands'); retired = (await import('./words')).retired
    await import('../suites/stage/stageCommands')
    const { useStudio } = await import('./studioStore'), { useStage } = await import('../suites/stage/stageStore')
    useStudio.setState({ on: true, room: 'storyboard', view: 'picture', opened: { picture: 'p', keyframe: 'k' }, side: 'clay' })
    const obj = { id: 'fig_1', kind: 'mannequin', name: 'Mara', visible: true, locked: false, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] } }
    useStage.setState({ current: { id: 's', name: 'x', purpose: 'keyframe', objects: [obj], cameras: [{ id: 'c', name: 'Camera 1', pos: [0, 1, 4], target: [0, 1, 0], focal_mm: 35 }], active_camera: 'c' } as never, selected: 'fig_1' })
  }, 60000)
  const bar = () => menus.MENUS.find((m) => m.id === 'clay')!.items()
  it('names every tool, and only commands there are', () => {
    const all = words(bar())
    expect(all).toEqual(expect.arrayContaining(['Pick', 'Move', 'Turn', 'Size', 'Block', 'Ground', 'Pose somebody', 'Through the camera', 'Undo']))
    expect(all.filter((w) => w.startsWith('gone'))).toEqual([])
  })
  it('uses none of the words the new version gave up, in the bar and in the right-click menus', () => {
    const all = [bar(), menus.clayThingMenu(), menus.clayFloorMenu(), menus.clayCameraMenu()].flatMap(words)
    expect(all.filter((w) => retired(w).length)).toEqual([])
  })
  it('says why something in it cannot be used', () => {
    menus.giveReasons()
    const silent = flat(bar()).flatMap((i) => ('cmd' in i ? [commands.command(i.cmd)!] : [])).filter((c) => c.when && !c.why).map((c) => c.id)
    expect(silent).toEqual([])
  })
  it('holds everything the right-click menus have', () => {
    const ids = (m: MenuItem[]) => flat(m).flatMap((i) => ('cmd' in i ? [i.cmd] : [])), inBar = new Set(ids(bar()))
    expect([menus.clayThingMenu(), menus.clayFloorMenu(), menus.clayCameraMenu()].flatMap(ids).filter((c) => !inBar.has(c))).toEqual([])
  })
  it('has nothing of the timeline: no keys, clips or passes in a keyframe’s clay', () => {
    const off = ['stage.shot.passes', 'stage.anim.keyCamera', 'stage.anim.keyObject'].filter((c) => commands.isEnabled(commands.command(c)!))
    expect(off).toEqual([])
  })
  describe('of a shot (4d)', () => {
    const motion = () => menus.MENUS.find((m) => m.id === 'motion')!.items(), ids = (m: MenuItem[]) => flat(m).flatMap((i) => ('cmd' in i ? [i.cmd] : []))
    beforeAll(async () => {
      const { useStudio } = await import('./studioStore'), { useStage } = await import('../suites/stage/stageStore'), { useShots } = await import('./shotStore')
      const { useSession } = await import('../store/session')
      useSession.setState({ project: { open: true, path: 'p', name: 'p' } as never })
      useStudio.setState({ room: 'shot', opened: null, side: 'picture' })
      useShots.setState({ id: 'b', shows: 'clay', beginning: false, view: { shots: [{ id: 'b', name: 'Shot 1', scene: 's', fixed: false, time: { fps: 24, frames: 48, moments: [{ keyframe: 'k', frame: 0, strength: null }] } }], off: [], pictures: {}, clays: {} } as never })
      useStage.setState((s) => ({ current: { ...s.current!, purpose: 'stage', range: { start: 0, end: 47 }, keyframes: { camera: { c: [{ frame: 0, ease: 'smooth' }] }, objects: { fig_1: [{ frame: 0, ease: 'smooth' }, { frame: 40, ease: 'smooth' }] } } } as never, frame: 0, selected: 'fig_1' }))
    })
    it('has the keys, how they are reached, trails, lanes, ways to walk and motions, in its own words', () => {
      const all = words(motion())
      expect(all).toEqual(expect.arrayContaining(['Key the camera here', 'Key what is picked here', 'Smooth through this key', '50 % of the way', 'The right hand', 'Draw the way somebody walks', 'Motions…', 'Record the clay']))
      expect([...all, ...words(menus.clayThingMenu()), ...words(menus.clayCameraMenu())].filter((w) => w.startsWith('gone') || retired(w).length)).toEqual([])
    })
    it('says why something in it cannot be used', () => {
      expect(flat([...bar(), ...motion()]).flatMap((i) => ('cmd' in i ? [commands.command(i.cmd)!] : [])).filter((c) => c.when && !c.why).map((c) => c.id)).toEqual([])
    })
    it('gives a right-click the keys too, at most ten entries, and nothing that is not in the bar', () => {
      const inBar = new Set([...ids(bar()), ...ids(motion())]), each = [menus.clayThingMenu(), menus.clayFloorMenu(), menus.clayCameraMenu()]
      expect(words(each[0])).toContain('Keys')
      expect(ids(each[0])).toContain('stage.anim.way.hold')
      expect(each.map((m) => m.filter((i) => !('sep' in i)).length).filter((n) => n > 10)).toEqual([])
      expect(each.flatMap(ids).filter((c) => !inBar.has(c))).toEqual([])
    })
    it('Undo in the bar is the shot’s: its times and its clay', () => {
      expect(ids(menus.MENUS.find((m) => m.id === 'edit')!.items()).slice(0, 2)).toEqual(['studio.shot.undo', 'studio.shot.redo'])
    })
  })
})
