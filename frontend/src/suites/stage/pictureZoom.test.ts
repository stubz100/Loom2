// D227 (proto01_rig 01 FD1): the skeleton bench's picture zoom — the view's arithmetic and the points' names.
import { describe, expect, it } from 'vitest'
import { frameAround, handPointColour, heldTo, MAX_ZOOM, panBy, zoomAbout, zoomOf, type Box } from './pictureView'
import { HAND_EDGES } from './passes'
import { handSide, pointName } from './skeleton'
import { closerBox, surestHand } from './benchState'

const base: Box = [100, 50, 800, 900]
const close = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6))

describe('the picture zoom', () => {
  it('zooms about the pointer: the point under it stays put', () => {
    const at: [number, number] = [300, 400]
    const v = zoomAbout(base, at, 0.5, base)
    close(v, [200, 225, 400, 450])
    expect((at[0] - v[0]) / v[2]).toBeCloseTo((at[0] - base[0]) / base[2], 9)   // the same fraction of the view across
    expect(zoomOf(v, base)).toBeCloseTo(2, 9)
  })
  it('goes no further out than the pane frames it, no further in than MAX_ZOOM', () => {
    expect(zoomAbout(base, [500, 500], 3, base)).toEqual(base)
    let v = base
    for (let i = 0; i < 40; i++) v = zoomAbout(v, [500, 500], 0.7, base)
    expect(zoomOf(v, base)).toBeCloseTo(MAX_ZOOM, 6)
    const back = zoomAbout(zoomAbout(base, [500, 500], 0.5, base), [500, 500], 10, base)
    close(back, base)
  })
  it('pans the way the pointer moves', () => {
    expect(panBy([10, 20, 100, 100], [5, -8])).toEqual([5, 28, 100, 100])
  })
  it('frames the seen points, padded, square, at least the minimum', () => {
    const b = frameAround([[10, 10, 0.9], [30, 50, 0.8], [500, 500, 0.1], null], 0.5, 20)!
    close(b, [-20, -10, 80, 80])
    close(frameAround([[100, 100, 1]], 0.5, 40)!, [80, 80, 40, 40])
    expect(frameAround([[1, 1, 0.1]], 0.5, 40)).toBeNull()
  })
  it('holds a frame to MAX_ZOOM about its centre', () => {
    const b = heldTo([100, 100, 10, 10], base)
    close(b, [105 - base[2] / MAX_ZOOM / 2, 105 - base[2] / MAX_ZOOM / 2, base[2] / MAX_ZOOM, base[2] / MAX_ZOOM])
    expect(heldTo([0, 0, 400, 400], base)).toEqual([0, 0, 400, 400])
  })
  it("colours a hand's points as the Hands view's edges, the wrist white", () => {
    expect(handPointColour(0, HAND_EDGES)).toBe('#ffffff')
    expect(handPointColour(1, HAND_EDGES)).toBe('hsl(0 95% 55%)')
    expect(handPointColour(20, HAND_EDGES)).toBe(`hsl(${Math.round((19 / 20) * 360)} 95% 55%)`)
  })
})

describe("the points' names", () => {
  it('names the body, the hands and the feet by the character\'s side', () => {
    expect(pointName('pose', 4)).toBe('right wrist')
    expect(pointName('pose', 0)).toBe('nose')
    expect(pointName('hand_left', 0)).toBe('left hand · wrist')
    expect(pointName('hand_left', 6)).toBe('left hand · index 2')
    expect(pointName('hand_right', 20)).toBe('right hand · pinky 4')
    expect(pointName('feet', 2)).toBe('left heel')
    expect(pointName('feet', 3)).toBe('right big toe')
    expect(pointName('hand_left', 1, 'right')).toBe('right hand · thumb 1')
  })
  it("takes a hand list for the hand at its nearer wrist (SDPose's hand_left is at the character's right wrist)", () => {
    const pose = Array.from({ length: 18 }, () => [0, 0, 0]); pose[4] = [300, 500, 0.9]; pose[7] = [700, 500, 0.9]
    const hand = (x: number) => [[x, 520, 0.9]]
    expect(handSide({ pose, hand_left: hand(305), hand_right: hand(698) }, 'hand_left')).toBe('right')
    expect(handSide({ pose, hand_left: hand(305), hand_right: hand(698) }, 'hand_right')).toBe('left')
    expect(handSide({ pose, hand_left: hand(690), hand_right: hand(310) }, 'hand_left')).toBe('left')
    expect(handSide({ pose: pose.map(() => [0, 0, 0]), hand_left: hand(305) }, 'hand_left')).toBe('left')   // no wrists seen: by its key
    const unsureWrist = [[690, 520, 0.1], ...Array.from({ length: 20 }, () => [300, 540, 0.9])]   // its own wrist point unsure (a closer read)
    expect(handSide({ pose, hand_left: unsureWrist }, 'hand_left')).toBe('right')
  })
})

describe('the hands read closer (E83, D228)', () => {
  it("crops a square round the hand's seen points and its wrist, 1.6× their extent, at least 6 % of the picture", () => {
    const hand = [[100, 100, 0.9], ...Array.from({ length: 20 }, (_, i) => [90 + (i % 5) * 5, 110 + Math.floor(i / 5) * 5, 0.9])]
    expect(closerBox(hand, [100, 90, 0.9], 1000)).toEqual([70, 78, 60, 60])        // extent 35 (y 90…125) · 1.6 = 56 < 60 = 6 % of 1000; centred on (100, 107.5)
    const big = hand.map((q) => [q[0] * 4, q[1] * 4, q[2]])
    const b = closerBox(big, undefined, 1000)!
    expect(b[2]).toBe(Math.round(Math.max(60, (125 * 4 - 400) * 1.6)))
    expect(closerBox(hand.slice(0, 4), [100, 90, 0.9], 1000)).toBeNull()
  })
  it('takes the surest hand of any person and counts its seen points', () => {
    const flat = (c: number) => Array.from({ length: 21 }, (_, i) => [i, i, i < 12 ? c : 0.1]).flat()
    const h = surestHand([{ hand_left_keypoints_2d: flat(0.5), hand_right_keypoints_2d: flat(0.9) }])!
    expect(h.hand[0][2]).toBe(0.9)
    expect(h.seen).toBe(12)
    expect(surestHand([{ hand_left_keypoints_2d: [], hand_right_keypoints_2d: [1, 2] }])).toBeNull()
  })
})
