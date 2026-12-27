// RG1 (D187, D188): the hand and feet pictures — their words (the server's cases, shared: orchestrator/tests/fixtures/ref_words.json), the
// run's recipe (the framing's sentence and the picture's own words; no subject, no mention, no Look — E62 a), the square frame, the slot's
// read state.
import { afterEach, describe, expect, it } from 'vitest'
import cases from '../../../../orchestrator/tests/fixtures/ref_words.json'
import type { Profile, ProfileVersion } from '../../api/types'
import { DEFAULT_PANEL, recipeFromPanel, type Panel } from '../../suites/generate/generateStore'
import { useStory } from '../../suites/story/storyStore'
import { partOf, PART_PX, refFrame, refTree } from './make'
import { partPrompt, partWords, sheetWords } from './refWords'

const v = (extra: Partial<ProfileVersion> = {}): ProfileVersion => ({ id: 'v1', label: 'v1', state: 'open', group_id: 'grp_r', candidates_group_id: null, hero_asset_id: null,
  appearance: 'a gaunt grey ghoul with long bony fingers and black claws', outfit: 'a tattered robe', colours: [], marks: '', body: null,
  anim_ref_asset_id: null, anim_ref_back_asset_id: null, anim_ref_side_asset_id: null, hand_ref_asset_id: null, feet_ref_asset_id: null, mouth: {}, hand_words: '', feet_words: '',
  hand_points: null, feet_points: null, hand_note: null, feet_note: null, ...extra }) as unknown as ProfileVersion
const GHOUL = (ver: ProfileVersion): Profile => ({ id: 'prf_g', name: 'Grisk', cls: 'character', current: 'v1', schema_version: 2, revision: 0, voice_id: null, created_at: '', updated_at: '', versions: [ver] }) as unknown as Profile
const HAND = 'A right hand alone, seen from the front with the palm facing the camera, the fingers straight and spread apart, the whole hand and the wrist inside the picture, plain light grey background, soft even studio light'

afterEach(() => useStory.setState({ profiles: [], profilesLoaded: false }))

describe('RG1: the pictures\' words', () => {
  it('the sheet\'s clauses about the hand or the feet, as the server picks them', () => {
    for (const c of cases.cases) {
      expect(sheetWords(c.appearance, c.outfit, c.marks, 'hand')).toBe(c.hand)
      expect(sheetWords(c.appearance, c.outfit, c.marks, 'feet')).toBe(c.feet)
    }
  })
  it('the author\'s own words first; the prompt is the sentence, then the words after a colon (hands.part_prompt)', () => {
    expect(partWords(v(), 'hand')).toBe('a gaunt grey ghoul, long bony fingers and black claws')   // what it is leads (the rig)
    expect(partWords(v({ hand_words: ' four long fingers ' }), 'hand')).toBe('four long fingers')
    expect(partWords(v(), 'feet')).toBe('a gaunt grey ghoul, a tattered robe')
    expect(partPrompt(HAND, ' long bony fingers. ')).toBe(`${HAND}: long bony fingers.`)
    expect(partPrompt(`${HAND}.`, '')).toBe(`${HAND}.`)
  })
})

describe('D281: the wide sky framing in a place\'s Make', () => {
  it('is its own wide frame, and the run sends the sky alone — the place not, the Look kept', () => {
    const SKY = 'The sky alone over a level horizon.'
    expect(refFrame('place', 960, 544, 'sky')).toEqual([1536, 640])
    expect(refTree('place', SKY, DEFAULT_PANEL.tree.camera, 'sky')).toEqual({ composition: SKY })
    const panel: Panel = { ...DEFAULT_PANEL, prompt_mode: 'tree', ref_framing: 'sky', tree: { ...DEFAULT_PANEL.tree, composition: SKY, scene_link: { profile_id: 'prf_q', version: 'v1', note: 'low rain clouds' } as never } }
    const r = recipeFromPanel(panel)
    expect([r.prompt_mode, r.prompt_text, r.prompt_json, r.mentions]).toEqual(['text', 'The sky alone over a level horizon: low rain clouds.', undefined, []])
    expect(recipeFromPanel({ ...panel, ref_framing: null }).prompt_mode).toBe('tree')
  })
})

describe('RG1: the hand and feet framings in World\'s Make', () => {
  it('a square 1024 frame, the sentence alone as the framing words (no camera)', () => {
    expect(partOf('hand')).toBe('hand'); expect(partOf('apose_front')).toBeNull(); expect(partOf(null)).toBeNull()
    expect(refFrame('character', 960, 544, 'hand')).toEqual([PART_PX, PART_PX])
    expect(refTree('character', HAND, DEFAULT_PANEL.tree.camera, 'hand')).toEqual({ composition: HAND })
  })
  it('the run sends the words about the hand alone — no subject, no mention, no Look (E62 a: they drew the whole person)', () => {
    useStory.setState({ profiles: [GHOUL(v({ hand_words: 'long thin grey fingers' }))], profilesLoaded: true })
    const panel: Panel = { ...DEFAULT_PANEL, prompt_mode: 'tree', ref_framing: 'hand', style_id: 'sty_noir',
      tree: { ...DEFAULT_PANEL.tree, composition: HAND, subjects: [{ ...(DEFAULT_PANEL.tree.subjects?.[0] ?? {}), description: '', profile_id: 'prf_g', version: 'v1' } as never] },
      mentions: [{ group_id: 'grp_r', name: 'Grisk', profile_id: 'prf_g' }] }
    const r = recipeFromPanel(panel)
    expect([r.prompt_mode, r.prompt_text, r.prompt_json, r.mentions, r.style_id]).toEqual(['text', `${HAND}: long thin grey fingers.`, undefined, [], null])
    const a = recipeFromPanel({ ...panel, ref_framing: 'apose_front' })                     // an A-pose still carries its subject
    expect([a.prompt_mode, a.mentions?.length]).toEqual(['tree', 1])
  })
})
