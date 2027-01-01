// S2b (D315, .docs/proto05/19 §4): with its new joints at rest the skeleton stands where the twelve-joint one stood, to a millionth of a metre —
// the joints, the openpose's points, the skinned figure's bones, its hands and feet — in every preset and twelve drawn poses, on four bodies.
// sameAsBefore.json was written by the code of d0856a4c, the last one with twelve joints.
import { expect, it } from 'vitest'
import { mannequin } from './builders'
import { makeDetailed } from './detailed'
import before from './sameAsBefore.json'
import { measured } from './sameAsBefore.testing'

it('the skeleton stands where the twelve joints stood', () => {
  const now = measured(mannequin, makeDetailed), was = before as Record<string, number[]>
  expect(Object.keys(now)).toEqual(Object.keys(was))
  let worst = 0, where = ''
  for (const [k, v] of Object.entries(was)) {
    expect(now[k]).toHaveLength(v.length)
    v.forEach((x, i) => { const d = Math.abs(x - now[k][i]); if (d > worst) { worst = d; where = `${k} [${i}]` } })
  }
  expect([where, worst < 1e-6]).toEqual([where, true])
})
