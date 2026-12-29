// proto05 wave 2 (D295), 2c: picking a thing — a click looks at once and a click meanwhile looks once more, what was clicked is forgotten
// with the selection or the tool, nothing can be done with nothing, and *Change it* only opens its settings.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../api/client'
import type { Job } from '../api/types'
import { isEnabled, command, type MenuItem } from '../frame/commands'
import { useSession } from '../store/session'
import { AI_DEFAULT, useAiPanel } from '../suites/edit/aiPanelStore'
import { setShowAi } from '../suites/edit/editCommands'
import { useEditor } from '../suites/edit/editorStore'
import { useCast, type CastView } from './castStore'
import { pictureMenu } from './menus'
import { addToCast, CUT, followPicks, look, noCast, notPicked, thisIs, thisIsItems, usePick } from './pick'
import { useStudio } from './studioStore'

const sent: { url: string; body: Record<string, unknown> }[] = []
const wait = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0)) }
const looks = () => sent.filter((s) => s.url.endsWith('/ai')).map((s) => (s.body.recipe as { mode: string; points: { label: number }[]; box: unknown; text: string }))
const click = (label: 0 | 1 = 1) => { const p = useEditor.getState().aiPrompt; useEditor.setState({ aiPrompt: { ...p, points: [...p.points, { x: 5, y: 5, label }] } }); useAiPanel.getState().set({ selModel: 'sam', selMode: 'points' }) }
const ended = (id: string, status: 'done' | 'failed' = 'done', coverage = 0.2) => useSession.setState({ jobs: { ...useSession.getState().jobs, [id]: { id, status, result: { selection: { coverage } } } as unknown as Job } })
const picked = () => useEditor.setState({ selection: { width: 8, height: 8, version: 1, destroy: () => undefined } as never })
const version = (id: string, label: string) => ({ id, label, group: `g_${id}`, final: false, chosen: true, basis: [], words: '', appearance: '', outfit: '', colours: [], marks: '', height_m: null, clay: null, has_set: false })
const CAST = { members: [{ id: 'm1', name: 'Mara', cls: 'character', current: 'v1', revision: 1, picture: null, voice_id: null, versions: [version('v1', 'raincoat'), version('v2', 'soaked')] }, { id: 'm2', name: 'Joe', cls: 'character', current: 'v1', revision: 1, picture: null, voice_id: null, versions: [version('v1', 'v1')] }],
  keyframes: [{ keyframe: 'k1', picture: 'p1', revision: 1, who: [{ id: 'e1', member: 'm2', version: 'v1', how: 'said', box: null, older: [], left: false }], asked: { m1: 'v2' }, redone: {} }] } as unknown as CastView
let off: () => void, n = 0

beforeEach(() => {
  sent.length = 0; n = 0
  setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
  useSession.setState({ project: { open: true } as never, jobs: {}, toasts: [], models: [{ id: 'sam', health: 'ok' }] as never,
    capabilities: { models: {}, tools: { matte: { order: 0, label: 'Subject', recipes: { segment: ['subject'] } }, sam: { order: 1, label: 'SAM 3', recipes: { segment: ['text', 'points', 'box'] } } }, defaults: { segment: 'matte' } } as never })
  useAiPanel.setState({ ...AI_DEFAULT })
  useEditor.setState({ doc: { id: 'd1', w: 8, h: 8, layers: [] } as never, tool: 'ai', aiPrompt: { points: [], box: null }, selection: null, quickMask: false, editingMask: false, transform: null, lassoPoly: null, sync: async () => true })
  useStudio.setState({ room: 'storyboard', view: 'picture', opened: { picture: 'p1', keyframe: 'k1' }, making: 'new' })
  useCast.setState({ view: CAST, open: null })
  usePick.setState({ atOnce: true, form: false, looking: null, ...CUT })
  vi.stubGlobal('fetch', vi.fn(async (r: Request) => {
    const url = new URL(r.url).pathname
    if (r.method !== 'GET') sent.push({ url, body: await r.json() })
    const reply = url.endsWith('/ai') ? { jobs: [{ id: `j${++n}`, status: 'queued' }] } : url === '/cast/cut' ? { asset: {}, profile: { id: 'm1', name: 'Mara' }, who: 'e9' } : url === '/cast' ? CAST : { picture: 'p1', revision: 1, who: [] }
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
  off = followPicks()
})
afterEach(() => { off(); setShowAi(null); vi.unstubAllGlobals(); useEditor.setState({ doc: null, selection: null, tool: 'brush' }) })

describe('looking for a thing', () => {
  it('a click looks at once, as points', async () => {
    click(); await wait()
    expect(looks()).toMatchObject([{ mode: 'points', points: [{ label: 1 }] }])
    expect(usePick.getState().looking).toBe('j1')
  })
  it('clicks while it looks make it look once more, with all of them', async () => {
    click(); await wait(); click(); click(0); await wait()
    expect(looks()).toHaveLength(1)
    ended('j1'); await wait()
    expect(looks()).toHaveLength(2)
    expect(looks()[1].points.map((p) => p.label)).toEqual([1, 1, 0])
    ended('j2'); await wait()
    expect([looks().length, usePick.getState().looking]).toEqual([2, null])
  })
  it('waits for Look for it when it should not look at every click, and never for a part to leave out alone', async () => {
    click(0); await wait()
    usePick.setState({ atOnce: false }); click(); await wait()
    expect(looks()).toEqual([])
    await look()
    expect(looks()).toHaveLength(1)
  })
  it('says so when nothing was found, and does not look again after a failure', async () => {
    click(); await wait(); ended('j1', 'done', 0); await wait()
    expect(useSession.getState().toasts.at(-1)?.text).toMatch(/^Nothing found there/)
    click(); await wait(); click(); await wait(); ended('j2', 'failed'); await wait()          // clicked on while it looked, and that failed
    expect(looks()).toHaveLength(2)
  })
  it('forgets the clicks with the selection, and with the tool', async () => {
    click(); picked(); await wait(); useEditor.setState({ selection: null }); await wait()
    expect(useEditor.getState().aiPrompt.points).toEqual([])
    click(); await wait(); useEditor.setState({ tool: 'brush' }); await wait()
    expect(useEditor.getState().aiPrompt.points).toEqual([])
  })
})

describe('what is picked', () => {
  it('says why nothing can be done', () => {
    expect(notPicked()).toBe('pick a thing in the picture first')
    picked(); expect([notPicked(), noCast()]).toEqual([null, null])
    useStudio.setState({ opened: null }); expect([notPicked(), noCast()]).toEqual([null, 'save the picture first'])
    useEditor.setState({ quickMask: true }); expect(notPicked()).toBe('finish the mask first')
    useStudio.setState({ view: 'board' }); expect(notPicked()).toBe('open a picture first')
    expect(isEnabled(command('studio.pick.change')!)).toBe(false)
  })
  it('is somebody: in the version the keyframe asks for, or the one that was named', async () => {
    picked()
    await thisIs(CAST.members[0]); await thisIs(CAST.members[0], 'v1'); await thisIs(CAST.members[1])
    expect(sent.map((s) => [s.url, s.body])).toEqual([['v2'], ['v1'], [null]].map(([v], i) => ['/cast/pictures/p1/who', { member: i < 2 ? 'm1' : 'm2', version: v, document_id: 'd1' }]))
  })
  it('lists everyone, those with several versions as a menu, and ticks who is in it', () => {
    picked()
    expect(thisIsItems()).toMatchObject([{ label: 'Joe', checked: true }, { label: 'Mara', items: [{ label: 'raincoat' }, { label: 'soaked' }] }])
  })
  it('goes into the cast as it is set', async () => {
    picked(); usePick.setState({ ground: null, margin: 12, form: true })
    expect(await addToCast({ kind: 'new', name: 'Mara', cls: 'character' }, 'face')).toBe(true)
    expect(sent[0]).toMatchObject({ url: '/cast/cut', body: { picture: 'p1', document_id: 'd1', to: { kind: 'new', name: 'Mara' }, shows: 'face', surroundings: false, ground: null, margin_pct: 12, say: true } })
    expect(usePick.getState().form).toBe(false)
  })
  it('Change it and Take it out open their settings and run nothing', () => {
    const shows = vi.fn(); setShowAi(shows); picked()
    command('studio.pick.out')!.run()
    expect(useAiPanel.getState()).toMatchObject({ op: 'inpaint', mode: 'remove' })
    command('studio.pick.change')!.run()
    expect(useAiPanel.getState()).toMatchObject({ op: 'inpaint', mode: 'fill' })
    expect(shows).toHaveBeenCalledTimes(2)
    expect(sent).toEqual([])
  })
  it('the right-click has at most ten entries, with something picked and without', () => {
    const count = (items: MenuItem[]) => items.filter((i) => !('sep' in i) && !('heading' in i)).length
    expect(count(pictureMenu())).toBeLessThanOrEqual(10)
    picked()
    expect(count(pictureMenu())).toBeLessThanOrEqual(10)
    expect(pictureMenu().slice(0, 2)).toMatchObject([{ label: 'This is' }, { cmd: 'studio.pick.add' }])
  })
})
