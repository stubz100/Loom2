// S3 (D317): the changes made to the joints in somebody's 3D body are kept at once, one after another, each with a way back; the settings a reading
// runs with are those that are shown; the commands say why when they cannot be used.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { http, setBackend } from '../api/client'
import { command, isEnabled } from '../frame/commands'
import { useSession } from '../store/session'
import { READ } from '../suites/stage/modelSkeleton.testing'
import { useStory } from '../suites/story/storyStore'
import { useCast } from './castStore'
import { useMemberClay } from './memberClay'
import './memberClayCommands'
import './skeletonCommands'
import { asRead, beginWith, frameBent, frameJoints, keyOf, moveJoints, pickJoint, pullJoint, readSkeleton, setSkeletonHow, setSkeletonUi, showJoint, skeletonHow, skeletonOf, skeletonOut, skeletonPart, stepSkeleton, useSkeleton, wasRead } from './skeletonStore'
import { useStudio } from './studioStore'

type Sent = { way: string; url: string; body: Record<string, unknown>; query?: unknown }
const sent: Sent[] = []
const person = (skeleton: unknown, more: object = {}) => ({ id: 'p1', cls: 'character', name: 'Walter', current: 'v1', versions: [{ id: 'v1', state: 'open', shell_asset_id: 'ast_model', anim_ref_asset_id: 'a', body_points: null, skeleton_how: null,
  skeleton_read: { of: 'ast_model', at: '1', joints: READ.joints, off_cm: {}, sides: {}, lost: [] }, body: { height_m: 1.65, skeleton }, poses: {}, ...more }] })
const now = () => useStory.getState().profiles[0].versions[0], joints = () => skeletonOf(now())!
const reply = (data: unknown) => ({ data, error: undefined, response: new Response() })

beforeEach(() => {
  sent.length = 0; vi.restoreAllMocks(); setBackend({ port: 1, token: 't' } as never)
  useStory.setState({ profiles: [person(READ)] as never, profilesLoaded: true, profileId: 'p1', versionId: 'v1' })
  useCast.setState({ view: { members: [{ id: 'p1', cls: 'character', name: 'Walter', current: 'v1', versions: [{ id: 'v1', basis: [], final: false }] }] } as never, member: 'p1', version: 'v1', onLook: null })
  useStudio.setState({ on: true, room: 'storyboard', view: 'cast' } as never); useMemberClay.setState({ on: true, part: { character: 'skeleton' } })
  useSession.setState({ project: { open: true } as never, jobs: {}, capabilities: { keypoints: { model_id: 'reader', models: [] }, params: {} } as never })
  useSkeleton.setState({ of: '' }); beginWith(keyOf('p1', now()))
  // the server's own part: what it keeps of a change
  vi.spyOn(http, 'PUT').mockImplementation((async (url: string, o: { body: Record<string, unknown> }) => {
    sent.push({ way: 'PUT', url, body: o.body }); await Promise.resolve()
    if (url.endsWith('settings')) return reply(person(joints(), { skeleton_how: o.body }))
    const s = (o.body.start ?? joints()) as typeof READ, move = (o.body.move ?? {}) as Record<string, number[]>, back = o.body.back as string[] | undefined, todo = back && (back.length ? back : s.by_hand)
    return reply(person({ ...s, joints: { ...s.joints, ...move, ...Object.fromEntries((todo ?? []).map((n) => [n, READ.joints[n]])) }, by_hand: [...new Set([...s.by_hand, ...Object.keys(move)])].filter((n) => !todo?.includes(n)) }))
  }) as never)
  vi.spyOn(http, 'POST').mockImplementation((async (url: string, o: { params: { query: unknown } }) => { sent.push({ way: 'POST', url, body: {}, query: o.params.query }); return reply({}) }) as never)
  vi.spyOn(http, 'DELETE').mockImplementation((async (url: string) => { sent.push({ way: 'DELETE', url, body: {} }); return reply(person(null)) }) as never)
})

describe('a joint set by hand', () => {
  it('is kept at once, goes back a step and forth again, and back as it was read', async () => {
    const was = READ.joints.r_elbow
    await pullJoint('r_elbow', [0.01, 0, 0], false)
    expect(joints().joints.r_elbow[0]).toBeCloseTo(was[0] + 0.01); expect(joints().by_hand).toEqual(['r_elbow'])
    await pullJoint('r_elbow', [0, 0.02, 0], false); expect(useSkeleton.getState().back.length).toBe(2)
    await stepSkeleton('back'); expect(joints().joints.r_elbow[1]).toBeCloseTo(was[1]); expect(joints().joints.r_elbow[0]).toBeCloseTo(was[0] + 0.01)
    await stepSkeleton('back'); expect(joints().joints.r_elbow).toEqual(was); expect(joints().by_hand).toEqual([])
    await stepSkeleton('forth'); await stepSkeleton('forth'); expect(joints().joints.r_elbow[1]).toBeCloseTo(was[1] + 0.02); expect(useSkeleton.getState().forth).toEqual([])
    await asRead(['r_elbow']); expect(joints().joints.r_elbow).toEqual(was); expect(useSkeleton.getState().back.length).toBe(3)
  })
  it('two pulled quickly both count, for the second begins where the first ended', async () => {
    await Promise.all([pullJoint('r_wrist', [0.01, 0, 0], true), pullJoint('r_wrist', [0.01, 0, 0], true)])
    expect(joints().joints.r_index_tip[0]).toBeCloseTo(READ.joints.r_index_tip[0] + 0.02)
  })
  it('a fault leaves everything as it was, and is said', async () => {
    vi.spyOn(http, 'PUT').mockResolvedValue({ error: { detail: 'not a joint' }, response: new Response(null, { status: 422 }) } as never)
    setSkeletonUi({ draft: {} }); expect(await moveJoints({ r_elbow: [0, 0, 0] })).toBe(false)
    expect(useSkeleton.getState()).toMatchObject({ draft: null, back: [] }); expect(joints().joints).toEqual(READ.joints)
  })
  it('a reading is one step back, too, and another 3D body begins anew', () => {
    wasRead(READ); expect(useSkeleton.getState().back).toEqual([READ])
    setSkeletonUi({ part: 'surface', sel: 'r_elbow' }); beginWith(keyOf('p1', { id: 'v1', shell_asset_id: 'another' }))
    expect(useSkeleton.getState()).toMatchObject({ back: [], sel: null, part: 'surface' })
    beginWith('p2/v1/x'); expect(useSkeleton.getState().part).toBeNull()
  })
  it('taken out, it can be had back', async () => {
    await skeletonOut(); expect(skeletonOf(now())).toBeNull()
    const t = useSession.getState().toasts.at(-1)!; t.action!.run(); await vi.waitFor(() => expect(skeletonOf(now())?.joints).toEqual(READ.joints))
  })
})

describe('how it is read', () => {
  it('a setting just typed is written before the reading starts', async () => {
    const typed = setSkeletonHow('p1', 'v1', { around: 24 }); await readSkeleton('body'); await typed
    expect(sent.map((x) => x.way)).toEqual(['PUT', 'POST']); expect(sent[0].body).toMatchObject({ around: 24, after_model: true, model_id: 'reader' }); expect(sent[1].query).toEqual({ step: 'body' })
    expect(skeletonHow(now()).around).toBe(24)
  })
})

describe('the two views', () => {
  it('look at a hand from its own side, and stay where somebody put them', () => {
    frameJoints('r_hand', READ.joints as never); expect(useSkeleton.getState().look.yaw).toBe(-90)
    setSkeletonUi({ look: { ...useSkeleton.getState().look, yaw: -140 } }); showJoint('r_index2', READ.joints as never); expect(useSkeleton.getState().look.yaw).toBe(-140)
    showJoint('l_index2', READ.joints as never); expect(useSkeleton.getState()).toMatchObject({ frame: 'l_hand', sel: 'l_index2', along: true }); expect(useSkeleton.getState().look.yaw).toBe(90)
    const at = useSkeleton.getState().look; frameBent({ ...READ.joints, r_wrist: [0, 1.4, 0] } as never); expect(useSkeleton.getState().look).toBe(at)
  })
  it('keep a hand in view when somebody is bent and it hangs elsewhere', () => {
    frameJoints('r_hand', READ.joints as never); const was = useSkeleton.getState().look.at
    frameBent(Object.fromEntries(Object.entries(READ.joints).map(([n, p]) => [n, [p[0], p[1] - 0.2, p[2]]])) as never)
    expect(useSkeleton.getState().look.at[1]).toBeCloseTo(was[1] - 0.2)
  })
  it('show the joints where there is a 3D body, the picture before', () => {
    expect([skeletonPart({ shell_asset_id: null, body_points: {} } as never, 'joints'), skeletonPart({ shell_asset_id: 's', body_points: null } as never, 'picture'), skeletonPart({ shell_asset_id: 's', body_points: {} } as never, 'surface'), skeletonPart({ shell_asset_id: 's', body_points: null } as never, null)])
      .toEqual(['picture', 'joints', 'surface', 'joints'])
  })
})

describe('the commands', () => {
  const c = (x: string) => command(`studio.member.skeleton.${x}`)!, can = (x: string) => isEnabled(c(x))
  it('act on the joint that is picked, and say why they cannot', async () => {
    expect([can('other'), can('back'), can('undo'), can('read'), can('hands'), can('out')]).toEqual([false, false, false, true, true, true]); expect(c('other').why!()).toBe('pick a joint first')
    pickJoint('chest'); expect(can('other')).toBe(false); expect(c('other').why!()).toBe('this one is in the middle')
    pickJoint('r_elbow'); expect(can('other')).toBe(true); expect(c('back').why!()).toBe('it stands as it was read')
    await pullJoint('r_elbow', [0.01, 0, 0], false); expect([can('back'), can('backAll'), can('undo'), can('redo')]).toEqual([true, true, true, false])
  })
  it('wait while they are read, and for a 3D body', () => {
    useSession.setState({ jobs: { j: { id: 'j', status: 'running', created_at: '1', origin: { surface: 'model_joints', ref: 'p1', payload: { version: 'v1' } } } } as never })
    expect([can('read'), can('hands'), can('out')]).toEqual([false, false, false]); expect(c('read').why!()).toBe('they are being read')
    useSession.setState({ jobs: {} }); useStory.setState({ profiles: [person(null, { shell_asset_id: null })] as never }); expect(c('read').why!()).toBe('there is no 3D body yet')
    useStory.setState({ profiles: [person({ ...READ, of: 'older' })] as never }); expect([can('read'), can('hands')]).toEqual([true, false]); expect(c('hands').why!()).toBe('read all the joints from this 3D body first')
  })
  it('leave a fixed look alone', () => {
    useStory.setState({ profiles: [person(READ, { state: 'final' })] as never }); expect([can('read'), can('undo'), can('out')]).toEqual([false, false, false]); expect(c('read').why!()).toMatch(/fixed/)
  })
})
