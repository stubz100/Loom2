import { describe, expect, it } from 'vitest'
import { layerHas, whichSeed } from './SameSeed'

describe('a picture that goes on from one made with the same seed (D305)', () => {
  it('names the pictures as the words call them', () => {
    expect([[2], [0], [0, 3], [1, 2, 4]].map(whichSeed)).toEqual(['image 2 has this seed', 'the open picture has this seed', 'the open picture and image 3 have this seed', 'image 1, image 2 and image 4 have this seed'])
  })
  it('looks at the layers that show, as they are now', () => {
    const made = { recipe: { model_id: 'm', seed: 5 } }, over = (visible: boolean) => [{ visible, children: [made] }, { visible: true }]
    expect([layerHas(over(true), 'm', [4, 5]), layerHas(over(false), 'm', [5]), layerHas(over(true), 'other', [5]), layerHas(over(true), 'm', [6]), layerHas([{ ...made, visible: false }], 'm', [5])]).toEqual([true, false, false, false, false])
  })
})
