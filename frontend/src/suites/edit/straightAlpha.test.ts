import { expect, test } from 'vitest'
import { straighten } from './straightAlpha'

test('a half-transparent colour comes back as it was painted; opaque and clear pixels are left alone; nothing runs over', () => {
  const px = new Uint8ClampedArray([74, 102, 102, 102, 12, 34, 56, 255, 9, 9, 9, 0, 200, 10, 0, 100])
  straighten(px)
  expect([...px]).toEqual([185, 255, 255, 102, 12, 34, 56, 255, 9, 9, 9, 0, 255, 26, 0, 100])      // 74 / 102 · 255 = 185
})
