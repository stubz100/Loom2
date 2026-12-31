// proto05 (D300, step 3d): one form, two versions' words.
import { afterEach, describe, expect, it } from 'vitest'
import { messages } from '../store/session'
import { retired } from '../studio/words'
import { inNewWords, motionly, plainly, say } from './say'

afterEach(() => { messages.plain = false })
describe('a form both versions show', () => {
  it('says today’s words in today’s loom2, whatever the new version calls it', () => {
    expect(say('Make the shell', 'Make the 3D body')).toBe('Make the shell')
    expect(say('No animation reference yet')).toBe('No animation reference yet')
    expect(plainly()).toBe(false)
  })
  it('says the new version’s while that is on the screen: its own text where there is one, else today’s with the words exchanged', () => {
    messages.plain = true
    expect(say('Make the shell', 'Make the 3D body')).toBe('Make the 3D body')
    expect(say('No animation reference yet')).toBe('No standing picture yet')
    expect(plainly()).toBe(true)
  })
  it('leaves none of the words the new version gave up, nor where something was decided', () => {
    for (const [was, now] of [['the shell\'s arm and the shells of the cast (D231)', 'the 3D body\'s arm and the 3D bodies of the cast'], ['The figure on the stage, in every scene (CS2, D187)', 'The figure in an arrangement, in every arrangement'], ['read from the reference', 'read from the picture']]) {
      expect(inNewWords(was)).toBe(now)
      expect(retired(inNewWords(was))).toEqual([])
    }
  })
  it('what somebody walks or waves with is a motion there, a clip is what a model makes (D304)', () => {
    const was = ['Drop a clip on the figure', 'Save it as an animation…', 'a motion clip, slowed', 'no clips yet']
    expect(was.map(motionly)).toEqual(was)
    messages.plain = true
    expect(was.map(motionly).filter((t) => /clip|animation/i.test(t) || !/motion/.test(t))).toEqual([])
  })
  it('does not touch a word that only looks like one', () => expect(inNewWords('eggshells, preferences and scenery')).toBe('eggshells, preferences and scenery'))
})
