// proto05 wave 3 (D300, step 3d): the parts of somebody's clay, what each needs first, and that nothing of today's World › Clay got lost.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Job } from '../api/types'
import type { Command } from '../frame/commands'
import { CLAY_TABS } from '../ui2/world/worldStore'
import { going, goingSays, has, jobOf, needs, partNow, PARTS, partOfSlot, SLOTS, slotsOf, thingsOf, type Clayed, type PartId } from './memberClay'

const body = { height_m: 1.75, joint_offsets: {} }
const V = (x: Record<string, unknown> = {}) => ({ id: 'v1', state: 'open', anim_ref_asset_id: null, anim_ref_back_asset_id: null, anim_ref_side_asset_id: null, anim_ref_note: null, body: null, body_fit_from: null, body_points: null, shell_asset_id: null, shell_from: null,
  model_asset_id: null, model_from: null, model_sides: null, sides: null, poses: {}, hero_asset_id: null, ...x }) as unknown as Clayed
const S = (part = {}) => ({ on: true, words: false, part, asking: null, from: 'basis' as const })

describe('the parts of a clay', () => {
  it('open on the first that is not there yet, until another one is opened or all are closed', () => {
    expect(partNow('character', V(), S())).toBe('standing')
    expect(partNow('character', V({ anim_ref_asset_id: 'a' }), S())).toBe('sizes')
    expect(partNow('character', V({ anim_ref_asset_id: 'a', body, body_fit_from: 'a' }), S())).toBe('body')
    expect(partNow('character', V({ anim_ref_asset_id: 'a', body, shell_asset_id: 's' }), S())).toBe('body')
    expect(partNow('prop', V(), S())).toBe('model')
    expect(partNow('character', V(), S({ character: 'poses' }))).toBe('poses')
    expect(partNow('character', V(), S({ character: null }))).toBeNull()
    expect(partNow('place', V({ place_set: { kind: 'room' } }), S())).toBe('set')
    expect(partNow('place', V(), S({ place: 'sky' }))).toBe('sky')
  })
  it('say what comes first, and nothing once it is there', () => {
    expect(needs('body', V())?.first).toBe('standing')
    expect(needs('skeleton', V())?.first).toBe('body')
    expect(needs('skeleton', V({ shell_asset_id: 's' }))).toBeNull()
    expect(needs('body', V({ anim_ref_asset_id: 'a' }))?.first).toBe('sizes')
    expect(needs('body', V({ anim_ref_asset_id: 'a', anim_ref_note: 'arms_close', body_points: {}, body_fit_from: 'a' }))?.first).toBe('standing')
    expect(needs('body', V({ anim_ref_asset_id: 'b', body_points: {}, body_fit_from: 'a' }))?.first).toBe('sizes')                 // read from an older picture
    expect(needs('skeleton', V({ anim_ref_asset_id: 'b', body_points: {}, body_fit_from: 'a' }))).toBeNull()                        // … the joints can still be looked at
    expect(needs('body', V({ anim_ref_asset_id: 'a', body_points: {}, body_fit_from: 'a' }))).toBeNull()
    for (const p of ['standing', 'sizes', 'poses', 'model', 'sides', 'set', 'round', 'sky'] as PartId[]) expect(needs(p, V())).toBeNull()
  })
  it('say what they have in a few words', () => {
    expect(has('standing', V({ anim_ref_asset_id: 'a', anim_ref_side_asset_id: 'c' }))).toBe('front, side')
    expect(has('sizes', V({ body, body_fit_from: 'old', anim_ref_asset_id: 'a' }))).toBe('1.75 m, from an older picture')
    expect(has('body', V({ shell_asset_id: 's', shell_from: 'old', anim_ref_asset_id: 'a' }))).toBe('from an older picture')
    const joints = (x: object) => V({ shell_asset_id: 's', body_points: {}, body: { ...body, skeleton: { kind: 'human', of: 's', how: 'model', joints: {}, by_hand: [], nose_y: 0.9, ...x } } })
    expect(has('skeleton', V({ shell_asset_id: 's', body_points: {}, body }))).toBeNull()                                              // points over a picture are not joints in the 3D body
    expect([has('skeleton', joints({})), has('skeleton', joints({ by_hand: ['r_elbow', 'head'] })), has('skeleton', joints({ how: 'picture' })), has('skeleton', joints({ of: 'old' }))])
      .toEqual(['read', 'read, 2 by hand', 'from the sizes', 'from an older 3D body'])
    expect(has('model', V({ model_asset_id: 'm' }))).toBe('from a file')
    expect(has('poses', V())).toBeNull()
    const sky = (x: object) => ({ id: 's', sky: { kind: 'dome', ...x } }), pano = (x: object = {}) => ({ picture_asset_id: null, photo_asset_id: null, relief_asset_id: null, relief_from: null, piece_id: null, sky_asset_id: null, ...x })
    expect(has('set', V({ pieces: [] }))).toBeNull()
    expect(has('set', V({ place_set: { kind: 'street' }, pieces: [{ id: 'a' }, sky({}), { id: 'r' }], pano: pano({ piece_id: 'r' }) }))).toBe('a street, 1 piece')      // neither the sky nor what is all round counts as one
    expect(has('set', V({ place_set: { kind: 'room', blocks: [] } }))).toBe('its own blocks')
    expect(has('round', V({ pano: pano() }))).toBeNull()
    expect(has('round', V({ pano: pano({ picture_asset_id: 'p' }) }))).toBe('a picture')
    expect(has('round', V({ pieces: [{ id: 'r' }], pano: pano({ picture_asset_id: 'new', relief_asset_id: 'x', relief_from: 'p', piece_id: 'r' }) }))).toBe('standing, from an older picture')
    expect(has('sky', V({ pano: pano({ sky_asset_id: 'p' }) }))).toBe('a picture, not on it yet')
    expect(has('sky', V({ pieces: [sky({ kind: 'band' })], pano: pano() }))).toBe('a wide picture')
  })
  it('list what was made for them, then the pictures it was made from, each once', () => {
    const of = (p: PartId, v: Clayed) => thingsOf([p], v).map((t) => [t.id, t.label])
    const someone = V({ anim_ref_asset_id: 'a', anim_ref_side_asset_id: 'c', shell_asset_id: 's' })
    expect(of('standing', someone)).toEqual([['a', 'from the front'], ['c', 'from the side']])
    expect(of('body', someone)).toEqual([['s', '3D body'], ['a', 'from the front']])
    expect(of('sizes', V())).toEqual([])
    expect(thingsOf(PARTS.character.map((p) => p.id), someone).map((t) => t.id)).toEqual(['s', 'a', 'c'])                          // no part open: everything, what was made first
    expect(of('model', V({ model_asset_id: 'm' }))[0]).toEqual(['m', '3D model'])
    const place = V({ pieces: [{ id: '1', asset_id: 'x', name: 'the shelf' }, { id: '2', asset_id: 'x', name: 'the shelf again' }, { id: 'r', asset_id: 'far' }, { id: 's', asset_id: 'blue', sky: { kind: 'dome' } }], pano: { picture_asset_id: 'p', photo_asset_id: null, relief_asset_id: 'd', relief_from: 'p', piece_id: 'r', sky_asset_id: null } })
    expect(of('set', place).filter(([id]) => id === 'x')).toEqual([['x', 'the shelf']])
    expect(of('set', place).map(([id]) => id)).not.toContain('far')
    expect(of('round', place)[0]).toEqual(['d', 'its depth'])
  })
  it('show the job their button started, of this one and this version only', () => {
    const J = (id: string, surface: string, ref: string, version: string, status: string, created_at: string) => ({ id, status, progress: 0.34, created_at, origin: { surface, ref, payload: { version } } }) as unknown as Job
    const jobs = Object.fromEntries([J('1', 'character_shell', 'p', 'v1', 'failed', '1'), J('2', 'character_shell', 'p', 'v1', 'running', '2'), J('3', 'character_shell', 'p', 'v2', 'queued', '3'), J('4', 'body_fit', 'q', 'v1', 'running', '4')].map((j) => [j.id, j]))
    expect(jobOf(jobs, 'body', 'p', 'v1')?.id).toBe('2')
    expect(goingSays(jobOf(jobs, 'body', 'p', 'v1'))).toBe('being made, 34 %')
    expect(goingSays(jobOf(jobs, 'body', 'p', 'v2'))).toBe('waits its turn')
    expect(going(jobOf(jobs, 'sizes', 'p', 'v1'))).toBe(false)
    expect(jobOf(jobs, 'poses', 'p', 'v1')).toBeNull()
  })
  it('a picture all round and a sky are told apart, though the same tool paints them', () => {
    const J = (id: string, step: string, status: string, created_at: string) => ({ id, status, progress: 0, created_at, origin: { surface: 'panorama', ref: 'p', payload: { version: 'v1', step } } }) as unknown as Job
    const jobs = Object.fromEntries([J('1', 'sky', 'running', '1'), J('2', 'words', 'queued', '2'), J('3', 'seam', 'queued', '3')].map((j) => [j.id, j]))
    expect(jobOf(jobs, 'sky', 'p', 'v1')?.id).toBe('1')
    expect(jobOf(jobs, 'round', 'p', 'v1')?.id).toBe('2')                                                                            // the one that is next, not the one asked for last
    expect(jobOf(jobs, 'set', 'p', 'v1')).toBeNull()
  })
  it('a set without a picture is looked down from its near end', async () => {
    const { atItsEnd } = await import('./clayParts')
    const room = atItsEnd({ kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 }, parts: {}, faces: [] } as never)
    expect(room.pos[0]).toBeCloseTo(0, 2); expect(room.pos[2]).toBeGreaterThan(2); expect(room.pos[2]).toBeLessThan(3)                 // inside, half a metre before its end
    expect(room.target[2]).toBeCloseTo(room.pos[2] - 1)
    expect(atItsEnd({ kind: 'ground', sizes: { size: 60, backdrop: 30 }, parts: {}, faces: [] } as never).pos[2]).toBeLessThanOrEqual(6.5)     // not from its far edge
  })
  it('a picture all round is looked at from its middle, at the height it stands by; one that does not stand has none', async () => {
    const { inItsMiddle } = await import('./clayParts')
    const pieces = [{ id: 'p1', floor_y: -0.7, transform: { pos: [1, 0, 2], rot: [0, 0, 0], scale: [2, 2, 2] } }]
    expect(inItsMiddle({ pieces, pano: { piece_id: 'p1' } } as never)).toEqual({ pos: [1, 1.4, 2], target: [1, 1.4, 1] })
    expect(inItsMiddle({ pieces, pano: { piece_id: null } } as never)).toBeNull()
    expect(inItsMiddle({ pieces: [], pano: { piece_id: 'p1' } } as never)).toBeNull()
  })
  it('the 3D view is framed again when the models have come, but not under the author’s hand', async () => {
    const { lookAt } = await import('./clayParts'), { viewport } = await import('../suites/stage/stageCommands'), was = { ...viewport }
    const frames = () => new Promise((r) => requestAnimationFrame(() => r(null)))
    for (const moved of [false, true]) {
      let come!: () => void, n = 0, pose = 0
      Object.assign(viewport, { freeTo: () => undefined, frame: () => { n += 1 }, freePose: () => ({ pos: [pose, 0, 0], target: [0, 0, 0] }), settled: () => new Promise<void>((ok) => { come = ok }) })
      lookAt({ id: 'p', cls: 'prop' })
      await frames(); await frames()
      expect(n).toBe(1)
      if (moved) pose = 1
      come(); await frames()
      expect(n).toBe(moved ? 1 : 2)
    }
    Object.assign(viewport, { freeTo: was.freeTo, frame: was.frame, freePose: was.freePose, settled: was.settled })
  })
  it('each picture belongs to one part of one kind', () => {
    for (const id of Object.keys(SLOTS) as (keyof typeof SLOTS)[]) expect(['character', 'prop', 'place'].filter((c) => partOfSlot(c as 'prop', id)).length, id).toBe(1)
    expect(slotsOf('sides').length).toBe(4)
  })
})

/** Everything today's World has for the clay of a character, a prop or a place, and where it is here: a command of the new version, or the reason it is not one. */
const WHERE: Record<string, string> = {
  'story.cast.bench': 'studio.cast.clay', 'cast.skeleton.open': 'studio.cast.clay', 'cast.skeleton.close': 'studio.cast.pictures',
  'story.cast.makeAnimRef': 'studio.slot.front.make', 'story.cast.makeAnimRefBack': 'studio.slot.back.make', 'story.cast.makeAnimRefSide': 'studio.slot.side.make',
  'story.cast.clearAnimRef': 'studio.slot.front.clear', 'story.cast.clearAnimRefBack': 'studio.slot.back.clear', 'story.cast.clearAnimRefSide': 'studio.slot.side.clear',
  'story.cast.fitBody': 'studio.member.sizes.read', 'story.cast.refitBody': 'studio.member.sizes.again', 'cast.shell.make': 'studio.member.body.make',
  'story.cast.makeModel': 'studio.member.model.make', 'story.cast.importModel': 'studio.member.model.file', 'story.cast.clearModel': 'studio.member.model.remove',
  'cast.prop.sides.frame': 'studio.member.sides.frame', 'cast.prop.sides.model': 'studio.member.sides.build',
  'story.cast.newVersion': 'studio.cast.version.new', 'story.cast.delete': 'studio.cast.remove', 'story.cast.useAsSubject': 'studio.cast.use', 'story.cast.lineup': 'studio.ownClay.begin',
  'cast.place.picture': 'studio.slot.set.make', 'cast.place.editPicture': 'studio.slot.set.open', 'cast.place.build': 'studio.member.set.build', 'cast.place.bake': 'studio.member.set.cast', 'cast.place.fill': 'studio.member.set.paint',
  'cast.place.clear': 'studio.member.set.clear', 'cast.place.things': 'studio.member.set.things', 'cast.place.round.open': 'studio.cast.clay', 'cast.place.round.edit': 'studio.slot.round.open',
  'cast.place.sky.wide': 'studio.slot.sky.make', 'cast.place.sky.seam': 'studio.member.sky.ends',
}
const REASONS: [RegExp, string][] = [
  [/^cast\.prop\.side\.(front|left|back|right)\.(bin|make|turn|edit|clear)$/, 'studio.slot.side_<side>.<choose, make, turn, open, clear>'],
  [/^cast\.place\.(starter|round|sky)\.[a-z]+$/, 'studio.member.<set, round, sky>.<the same>'],
  [/^cast\.place\.(fillFace|block\..+|blocks\.relay|things\.clean(Again)?)$/, 'buttons beside the face, the blocks and the things that move, in the part Set'],
  [/^cast\.skeleton\.(closer|mirror|sdpose)$/, 'buttons under the skeleton’s picture, the same ones'],
  [/^cast\.rig\.(body|shell)$/, 'the switch Joints · Surface in the part Skeleton'],
  [/^cast\.rig\./, 'the fitted hands and feet: their buttons show with their numbers, when somebody’s fitted ones are switched on (D296)'],
  [/^(cast\.skeleton\.test|story\.cast\.(testAnimRef|playAnimTest))$/, 'trying out how somebody moves: the Shot room (wave 4)'],
  [/^story\.cast\.(newVoice|deleteVoice|useLora|deleteLora)$/, 'voice and LoRA: in today’s loom2 (09)'],
  [/^story\.cast\.(openCandidates|openGroup|openInStory|next|editSheet|expand|lock)$/, 'finding one’s way in today’s World, and its state of a version'],
]
describe('today’s World › Clay', () => {
  let all: Command[] = []
  beforeAll(async () => {
    await import('../suites/story/storyCommands'); await import('../ui2/world/worldCommands'); await import('./menus')
    all = (await import('../frame/commands')).allCommands()
  })
  it('has every command here, or a reason why not', () => {
    const today = all.map((c) => c.id).filter((id) => /^(cast|story\.cast)\./.test(id))
    expect(today.length).toBeGreaterThan(30)
    expect(today.filter((id) => !WHERE[id] && !REASONS.some(([r]) => r.test(id)))).toEqual([])
    const here = new Set(all.map((c) => c.id))
    expect(Object.values(WHERE).filter((id) => !here.has(id))).toEqual([])
    for (const id of today.filter((x) => x.startsWith('cast.prop.side.'))) { const [, , , side, what] = id.split('.'); expect(here.has(`studio.slot.side_${side}.${{ bin: 'choose', edit: 'open' }[what] ?? what}`), id).toBe(true) }
    for (const id of today.filter((x) => /^cast\.place\.(starter|round|sky)\./.test(x) && !WHERE[x])) expect(here.has(id.replace('cast.place.', 'studio.member.').replace('starter', 'set')), id).toBe(true)
    expect(Object.keys(WHERE).filter((id) => !here.has(id))).toEqual([])                                                            // … and none that is gone
  })
  it('has every tab here', () => {
    const at: Record<string, PartId[]> = { 'character:build': ['standing', 'sizes', 'body'], 'character:skeleton': ['skeleton'], 'character:poses': ['poses'], 'prop:build': ['model'], 'prop:sides': ['sides'], 'place:build': ['set'], 'place:round': ['round'], 'place:sky': ['sky'] }
    for (const cls of ['character', 'prop', 'place'] as const) {
      expect(CLAY_TABS[cls].map((t) => `${cls}:${t.id}`).filter((t) => !at[t])).toEqual([])
      expect(CLAY_TABS[cls].flatMap((t) => at[`${cls}:${t.id}`]).filter((p) => !PARTS[cls].some((x) => x.id === p))).toEqual([])
    }
  })
})
