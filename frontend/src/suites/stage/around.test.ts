import { describe, expect, it } from 'vitest'
import { aroundOf, cameraAround, FRONT, seenAt, showsOf, turnedTo } from './around'

const box = { min: [-0.3, 0, -0.2], max: [0.3, 1.8, 0.2] }

describe('the camera that goes round somebody', () => {
  it('looks at their middle from the side asked for, and says it back', () => {
    const front = cameraAround(box, { turn: 0, tilt: 0, reach: 1 }, 0.8)
    expect(front.target).toEqual([0, 0.9, 0])
    expect(front.pos[0]).toBeCloseTo(0); expect(front.pos[1]).toBeCloseTo(0.9); expect(front.pos[2]).toBeGreaterThan(2)
    expect(cameraAround(box, { turn: 90, tilt: 0, reach: 1 }, 0.8).pos[0]).toBeCloseTo(front.pos[2])          // their left side
    for (const a of [FRONT, { turn: 90, tilt: 20, reach: 0.6 }, { turn: 180, tilt: 5, reach: 1.5 }, { turn: -45, tilt: 60, reach: 1 }]) {
      const c = cameraAround(box, a, 0.8), back = aroundOf(box, c.pos, c.target, 0.8)
      expect(Math.abs(back.turn)).toBeCloseTo(Math.abs(a.turn), 0); expect(back.tilt).toBeCloseTo(a.tilt, 0); expect(back.reach).toBeCloseTo(a.reach, 2)
    }
  })
  it('has all of them in the picture, in a tall and in a wide one', () => {
    const tall = cameraAround(box, { turn: 0, tilt: 0, reach: 1 }, 0.5).pos[2], wide = cameraAround(box, { turn: 0, tilt: 0, reach: 1 }, 16 / 9).pos[2]
    const half = (aspect: number) => 36 / aspect / 2 / 70                                                     // of the height seen, at one metre
    expect(half(0.5) * (tall - 0.4)).toBeGreaterThan(0.9); expect(half(16 / 9) * (wide - 0.4)).toBeGreaterThan(0.9)
  })
  it('names the picture taken from there, when it is one of the usual ones', () => {
    expect([0, 90, -90, 180, -170, 360].map((turn) => showsOf({ turn, tilt: 5, reach: 1 }))).toEqual(['front', 'side', 'side', 'back', 'back', 'front'])
    expect(showsOf({ turn: 50, tilt: 5, reach: 1 })).toBeNull(); expect(showsOf({ turn: 0, tilt: 60, reach: 1 })).toBeNull()
  })
})

describe('which side of a figure the camera sees', () => {
  const left = [0.2, 1.4, 0], right = [-0.2, 1.4, 0]                                                          // facing +z: their left is at +x
  it('goes by the shoulders', () => {
    expect(turnedTo(left, right, [0, 1.6, 3])).toBe('front'); expect(turnedTo(left, right, [1.5, 1.6, 3])).toBe('front')
    expect(turnedTo(left, right, [3, 1.6, 0])).toBe('side'); expect(turnedTo(left, right, [-3, 1.6, -0.5])).toBe('side')
    expect(turnedTo(left, right, [0.5, 1.6, -3])).toBe('behind')
    expect(turnedTo(right, left, [0, 1.6, 3])).toBe('behind')                                                 // turned about
  })
  it('knows from where, as a camera going round them would say it', () => {
    expect(seenAt(left, right, 0.9, [0, 0.9, 3])).toEqual({ turn: 0, tilt: 0 }); expect(seenAt(left, right, 0.9, [3, 0.9, 0])).toEqual({ turn: 90, tilt: 0 })
    expect(seenAt(left, right, 0.9, [0, 3.9, -3])).toEqual({ turn: 180, tilt: 45 }); expect(seenAt(left, left, 0.9, [0, 1, 3])).toBeNull()
    for (const a of [{ turn: 30, tilt: 10, reach: 1 }, { turn: -110, tilt: 40, reach: 2 }, { turn: 160, tilt: -5, reach: 1 }]) {          // there and back
      const c = cameraAround(box, a, 0.8)
      expect(seenAt(left, right, 0.9, c.pos)).toEqual({ turn: a.turn, tilt: a.tilt })
    }
    const quarter = seenAt([0, 1.4, -0.2], [0, 1.4, 0.2], 0.9, [3, 0.9, 0])!                                   // they face +x now: the camera stands before them
    expect(quarter.turn).toBe(0)
  })
  it('says nothing from straight above, or without shoulders', () => {
    expect(turnedTo(left, right, [0.1, 6, 0.2])).toBeNull(); expect(turnedTo(left, left, [0, 1, 3])).toBeNull()
  })
})
