// D278 (KY7): the reference pictures and the words that count them stay together.
import { describe, expect, it } from 'vitest'
import { addPictures, calls, movePicture, namePicture, putTag, readClip, removePicture, worldPictures, type RefClip } from './refPictures'

const pic = (id: string, name = '') => ({ asset_id: id, name })
const clip = (words: string, ...pictures: ReturnType<typeof pic>[]): RefClip => ({ pictures, prompt_text: words })

describe('clip references (KY7)', () => {
  it('adds up to the most, each picture once', () => {
    const c = addPictures(clip('w', pic('a')), [pic('a'), pic('b', 'Mara'), pic('b'), pic('c'), pic('d')], 3)
    expect(c.pictures).toEqual([pic('a'), pic('b', 'Mara'), pic('c')]); expect(c.prompt_text).toBe('w')
  })

  it('a picture moved keeps its place in the words', () => {
    const c = clip('<Picture 1> walks in < picture 2 >', pic('a'), pic('b'), pic('c'))
    expect(movePicture(c, 0, 1)).toEqual(clip('<Picture 2> walks in <Picture 1>', pic('b'), pic('a'), pic('c')))
    expect(movePicture(c, 0, -1)).toBe(c); expect(movePicture(c, 2, 1)).toBe(c)
    expect(movePicture(c, 1, 1).prompt_text).toBe('<Picture 1> walks in <Picture 3>')
  })

  it('a picture taken out: the later ones count down, its own tag becomes its name or goes', () => {
    const c = clip('<Picture 1> meets <Picture 2>, near <Picture 3>.', pic('a'), pic('b', 'Mara'), pic('c'))
    expect(removePicture(c, 1)).toEqual(clip('<Picture 1> meets Mara, near <Picture 2>.', pic('a'), pic('c')))
    expect(removePicture(c, 0).prompt_text).toBe('meets <Picture 1>, near <Picture 2>.')
    expect(removePicture(c, 2).prompt_text).toBe('<Picture 1> meets <Picture 2>, near.')
    expect(removePicture(c, 5)).toBe(c)
  })

  it('names one, and puts a tag at the caret or at the end', () => {
    expect(namePicture(clip('', pic('a'), pic('b')), 1, ' Mara ').pictures[1].name).toBe('Mara')
    expect(putTag('', 1)).toBe('<Picture 1>')
    expect(putTag('the woman from', 2)).toBe('the woman from <Picture 2>')
    expect(putTag('the woman from, reading', 1, 14)).toBe('the woman from <Picture 1>, reading')
    expect(putTag('from here', 1, 5)).toBe('from <Picture 1> here')
    expect(calls('from < PICTURE 2 >', 2)).toBe(true); expect(calls('from <Picture 12>', 1)).toBe(false)
  })

  it("reads a node's props, and World's pictures with the current version first", () => {
    expect(readClip({})).toEqual(clip(''))
    expect(readClip({ pictures: [{ asset_id: 'a' }], prompt_text: 'w' })).toEqual(clip('w', pic('a')))
    const v = (id: string, hero: string | null) => ({ id, label: id === 'v2' ? 'winter' : id, hero_asset_id: hero })
    expect(worldPictures([{ name: 'Mara', cls: 'character', current: 'v2', versions: [v('v1', 'h1'), v('v2', 'h2')] }, { name: 'Quay', cls: 'place', current: 'v1', versions: [v('v1', 'q'), v('v2', null)] },
      { name: 'Lamp', cls: 'prop', current: 'v1', versions: [v('v1', null)] }]).map((x) => [x.label, x.asset_id, x.name]))
      .toEqual([['Mara · winter', 'h2', 'Mara'], ['Mara · v1', 'h1', 'Mara'], ['Quay', 'q', 'Quay']])
  })
})
