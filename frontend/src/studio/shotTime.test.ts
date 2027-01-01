// proto05 wave 4 (D304): the moments of a shot out of keyframes
import { describe, expect, it } from 'vitest'
import { asOnBoard, atFrame, holds, moved, playedTo, playsFrom, runsOnBoard, sameTime, secs, whyNoShot, withLength, withRate, type ShotTime } from './shotTime'

const t: ShotTime = { fps: 24, frames: 120, moments: [{ keyframe: 'a', frame: 0, strength: null }, { keyframe: 'b', frame: 48, strength: 0.6 }, { keyframe: 'c', frame: 72, strength: null }] }
const at = (x: ShotTime) => x.moments.map((m) => `${m.keyframe}${m.frame}`).join(' ')

describe('playing', () => {
  it('goes as far as the clock says, at full, half and a quarter of the speed, forwards and backwards', () => {
    expect(([1, 0.5, 0.25] as const).map((p) => playedTo(10, 1000, 24, p, 1))).toEqual([34, 22, 16])
    expect(([1, 0.5, 0.25] as const).map((p) => playedTo(100, 1000, 24, p, -1))).toEqual([76, 88, 94])
    expect([0, 40, 42, 84].map((ms) => playedTo(5, ms, 24, 1, 1))).toEqual([5, 5, 6, 7])                            // a frame is over once its time is
    expect([playedTo(3, 1000, 24, 1, -1), playedTo(5, 125, 24, 1, 1)]).toEqual([-21, 8])
  })
  it('begins at the playhead, and at the other end where there is nothing left of its way', () => {
    expect([0, 50, 95].map((f) => playsFrom(f, 96, 1))).toEqual([0, 50, 0])
    expect([0, 50, 95].map((f) => playsFrom(f, 96, -1))).toEqual([95, 50, 95])
  })
})

describe('the moments of a shot', () => {
  it('say which keyframe shows, and for how long', () => {
    expect([0, 47, 48, 71, 72, 119].map((f) => atFrame(t, f))).toEqual([0, 0, 1, 1, 2, 2])
    expect([0, 1, 2].map((i) => holds(t, i))).toEqual([48, 24, 48])
    expect([secs(120, 24), secs(108, 24), secs(25, 24)]).toEqual(['5 s', '4.5 s', '1.04 s'])
  })
  it('move past each other, but the first stays and none leaves the shot or stands on another', () => {
    expect(at(moved(t, 'b', 60))).toBe('a0 b60 c72')
    expect(at(moved(t, 'b', 90))).toBe('a0 c72 b90')
    expect(at(moved(t, 'b', 72))).toBe('a0 c72 b73')
    expect(at(moved(t, 'b', 500))).toBe('a0 c72 b119')
    expect(at(moved(t, 'c', -5))).toBe('a0 c1 b48')
    expect(moved(t, 'a', 30)).toBe(t)
    const full: ShotTime = { ...t, frames: 74, moments: [t.moments[0], { ...t.moments[1], frame: 50 }, { ...t.moments[2], frame: 73 }] }
    expect(at(moved(full, 'b', 73))).toBe('a0 b72 c73')
    expect(moved(t, 'b', 60).moments[1].strength).toBe(0.6)
  })
  it('length and rate keep every keyframe in it', () => {
    expect(withLength(t, 200).frames).toBe(200)
    expect(withLength(t, 10).frames).toBe(73)
    expect(at(withRate(t, 16))).toBe('a0 b32 c48')
    expect(withRate(t, 16).frames).toBe(80)
    const near: ShotTime = { fps: 60, frames: 4, moments: [0, 1, 2].map((frame) => ({ keyframe: `k${frame}`, frame, strength: null })) }
    expect(at(withRate(near, 8))).toBe('k00 k11 k22')
    expect(withRate(near, 8).frames).toBe(3)
  })
  it('can be the board’s again; what is gone keeps its own', () => {
    const b = asOnBoard(t, (k) => ({ a: 1, b: 3 })[k as 'a' | 'b'] ?? null)
    expect(at(b)).toBe('a0 b24 c96'); expect(b.frames).toBe(144)
    expect(sameTime(t, { ...t, moments: [...t.moments] })).toBe(true); expect(sameTime(t, b)).toBe(false)
  })
})

describe('shots on the board', () => {
  const shots = [{ id: 's1', name: 'Shot 1', time: t }], order = ['x', 'a', 'b', 'y', 'c', 'z', 'q']
  it('are drawn in runs of neighbours', () => {
    const r = runsOnBoard(order, shots)
    expect(Object.keys(r)).toEqual(['a', 'b', 'c'])
    expect([r.a.first, r.a.last, r.b.first, r.b.last, r.c.first, r.c.last]).toEqual([true, false, false, true, true, true])
  })
  it('are made of free neighbours only', () => {
    const r = runsOnBoard(order, shots)
    expect(whyNoShot(['q', 'z'], order, r)).toBeNull()
    expect(whyNoShot(['x'], order, r)).toBeNull()
    expect(whyNoShot([], order, r)).toMatch(/pick keyframes/)
    expect(whyNoShot(['x', 'y'], order, r)).toMatch(/side by side/)
    expect(whyNoShot(['x', 'a'], order, r)).toBe('one of them stands in Shot 1')
  })
})
