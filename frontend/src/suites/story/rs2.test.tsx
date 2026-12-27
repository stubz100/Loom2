// RS2 (D197 G2; Q13, Q16; PG22): the run form shows what an image → 3D job runs and the run sends it — the version's kept settings, a
// change as its draft, the body of the shell's POST; a reference's make is Make's framing switched on (no job of its own).
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import type { Capabilities, Profile, ProfileVersion } from '../../api/types'
import { useSession } from '../../store/session'
import { useGenerate } from '../generate/generateStore'
import { frameReference } from '../../ui2/world/refFraming'
import { MeshRunForm } from './MeshRunForm'
import { meshKey, useStory } from './storyStore'

const v = (extra: Partial<ProfileVersion> = {}): ProfileVersion => ({ id: 'v1', label: 'v1', state: 'open', group_id: 'grp_r', candidates_group_id: null, hero_asset_id: null, mesh: null, fit: null, body_fit_report: null, guide: null,
  anim_ref_asset_id: 'ast_a', body_fit_from: 'ast_a', shell_asset_id: null, ...extra }) as unknown as ProfileVersion
const prof = (ver: ProfileVersion): Profile => ({ id: 'prf_1', name: 'Mara', cls: 'character', current: 'v1', versions: [ver], voice_id: null }) as unknown as Profile
const MESH = { model_id: 'pixal3d-test', label: 'Pixal3D · image → mesh', short: 'Pixal3D', health: 'present', missing: [], seconds: 243, cold_seconds: 361,
  models: [{ id: 'pixal3d-test', label: 'Pixal3D · image → mesh', short: 'Pixal3D', hint: null, seconds: 243 }], licences: {}, approx_gb: 1 }
// K1b: ImageToMesh's declarations as /capabilities.params serves them (orchestrator/loom2/recipes.py)
const MESH_PARAMS = [
  { key: 'model_id', label: 'model', help: 'The model that builds the 3D model.', kind: 'model', default: 'pixal3d-test', role: 'setting', declared: true },
  { key: 'resolution', label: 'resolution', help: 'The size the shape is refined at.', kind: 'choice', default: 1024, role: 'setting', declared: true,
    options: [{ value: 1024, label: '1024', hint: 'the measured default' }, { value: 1536, label: '1536', hint: "the template's own: finer, slower" }] },
  { key: 'faces', label: 'faces', help: 'How many triangles the mesh is reduced to.', kind: 'number', default: 50000, min: 2000, max: 700000, step: 1000, role: 'setting', declared: true },
  { key: 'seeds', label: 'seed', help: 'The seed of the shape and texture stages.', kind: 'seed', default: 0, role: 'setting', declared: true },
  ...([['texture', true, 'toggle'], ['structure_steps', 12], ['structure_cfg', 7.5], ['shape_steps', 20], ['shape_cfg', 7.5], ['detail_steps', 12], ['detail_cfg', 7.5],
  ['texture_steps', 12], ['texture_cfg', 1], ['remesh', 768], ['pad', 1.1], ['refine', 3], ['sides_lens_deg', 20]] as [string, number | boolean, string?][]).map(([key, d, kind]) => ({ key, label: key.replace('_', ' '), help: 'D232', kind: kind ?? 'number', default: d, role: 'setting', declared: true, more: true })),   // D232: the graph's own
]

let host: HTMLDivElement | null = null
beforeEach(() => { useSession.setState({ capabilities: { mesh: MESH, params: { image_to_mesh: MESH_PARAMS }, story: { model_id: 'klein-test', references: { character: { front: 'Full-body character reference, front view.', back: 'From behind.' } } } } as unknown as Capabilities }) })
afterEach(() => { host?.remove(); host = null; vi.unstubAllGlobals(); useStory.setState({ profiles: [], profileId: null, versionId: null, meshDraft: {} }) })

const mount = (p: Profile) => {
  host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(<MeshRunForm p={p} v={p.versions[0]} testId="shell-run-form" />))
  return host
}

describe('RS2: the image → 3D run form', () => {
  it('shows the one model as a tile and the measured defaults; a kept setting shows as kept', () => {
    const h = mount(prof(v()))
    expect([...h.querySelectorAll<HTMLElement>('.model-card')].map((c) => `${c.dataset.model}:${c.classList.contains('active')}`)).toEqual(['pixal3d-test:true'])
    expect(h.querySelector('[data-field="resolution"] button.active')!.textContent).toBe('1024')
    expect(h.querySelector<HTMLInputElement>('[data-field="faces"] input')!.value).toBe('50000')
    expect(h.querySelector<HTMLInputElement>('[data-field="seed"] input')!.value).toBe('0')
    expect(h.querySelector('.run-cost')!.textContent).toBe('≈ 4 min warm · 6 min cold')
    expect(h.querySelector('[data-field="faces"] [data-help]')!.getAttribute('title')).toBe('How many triangles the mesh is reduced to.')   // K1b: the declaration's help
    expect(h.querySelector<HTMLInputElement>('[data-field="faces"] input')!.step).toBe('1000')
    expect([...h.querySelectorAll('[data-field="resolution"] button')].map((b) => b.getAttribute('title'))).toEqual(['the measured default', "the template's own: finer, slower"])
    host!.remove()
    const kept = mount(prof(v({ mesh: { model_id: null, resolution: 1536, faces: 120000, seed: 7 } as never })))
    expect(kept.querySelector('[data-field="resolution"] button.active')!.textContent).toBe('1536')
    expect(kept.querySelector<HTMLInputElement>('[data-field="faces"] input')!.value).toBe('120000')
    expect(kept.querySelector('.run-cost')!.textContent).toContain('not measured yet')               // T8: no estimate invented for 1536
  })

  it("a change is the version's draft, and the make sends it as the job's settings", async () => {
    const p = prof(v({ body_points: { nose: [0, 0] } } as never))                                        // JF4: a body fitted to the A-pose (makeShell checks shellBlocked)
    useStory.setState({ profiles: [p], profileId: 'prf_1', versionId: 'v1' })
    const h = mount(p)
    act(() => { [...h.querySelectorAll<HTMLButtonElement>('[data-field="resolution"] button')].find((b) => b.textContent === '1536')!.click() })
    expect(useStory.getState().meshDraft[meshKey('prf_1', 'v1')]).toMatchObject({ model_id: null, resolution: 1536, faces: 50000, seed: 0, texture: true, remesh: 768 })
    const sent: { url: string; body: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: Request | string, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init)
      sent.push({ url: `${req.method} ${new URL(req.url).pathname}`, body: req.method === 'POST' ? await req.clone().json().catch(() => null) : null })
      return new Response(JSON.stringify({ job_id: 'job_1', source_asset_id: 'ast_a', model_id: 'pixal3d-test' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    await useStory.getState().makeShell()
    expect(sent[0]).toMatchObject({ url: 'POST /story/profiles/prf_1/versions/v1/shell', body: { model_id: null, resolution: 1536, faces: 50000, seed: 0, texture: true, structure_steps: 12 } })
    expect(useStory.getState().meshDraft[meshKey('prf_1', 'v1')]).toBeUndefined()                      // sent: the version keeps it now
    await useStory.getState().makeShell()
    expect(sent[1].body).toBeNull()                                                                    // no draft: the server runs what the version keeps
  })
})

describe('RS2 (PG22): a reference is framed in Make', () => {
  it("turns Make's framing on at D177's 2:3 for an A-pose and queues nothing", () => {
    useGenerate.getState().set({ width: 1280, height: 720, prompt_mode: 'tree', ref_framing: null })
    expect(frameReference('character', 'back')).toBe(true)
    const panel = useGenerate.getState().panel
    expect([panel.ref_framing, panel.width, panel.height]).toEqual(['apose_back', 784, 1168])
    expect(panel.tree.composition).toBe('From behind.')
    expect(frameReference('character', 'side')).toBe(false)                                            // no sentence for it in this build
  })
})

describe('RS2c: the set\'s sentences and the turn test', () => {
  it("shows each sentence with its default; a rewritten one is kept on the version, emptied it goes back to the default", async () => {
    const { SetWords } = await import('./SetRunForms')
    useSession.setState({ capabilities: { set: { words: [{ key: 'clean', label: 'the clean', default: 'Remove {what}: only what was behind {it} remains.' }] } } as unknown as Capabilities })
    const place = { id: 'prf_s', name: 'Pier', cls: 'place', current: 'v1', versions: [v({ set_run: { lens_deg: null, relief: 'cut', decimation: 2, fill_expand: 6, fill_feather: 8, clean_feather: 8, texel_m: null, words: {} } } as never)], voice_id: null } as unknown as Profile
    const put = vi.fn(async () => undefined)
    useStory.setState({ putSetRun: put } as never)
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<SetWords p={place} v={place.versions[0]} />))
    act(() => { host!.querySelector<HTMLButtonElement>('[data-testid="set-words"] button.link')!.click() })
    const ta = host.querySelector<HTMLTextAreaElement>('[data-word="clean"] textarea')!
    expect(ta.value).toBe('Remove {what}: only what was behind {it} remains.')
    act(() => { ta.value = 'Take out {what}.'; ta.dispatchEvent(new FocusEvent('blur', { bubbles: true })); ta.dispatchEvent(new FocusEvent('focusout', { bubbles: true })) })
    expect(put).toHaveBeenCalledWith('prf_s', 'v1', expect.objectContaining({ words: { clean: 'Take out {what}.' } }))
  })

  it("the turn test's form is the version's draft and the test sends it", async () => {
    const { AnimTestForm } = await import('./AnimTestForm')
    useSession.setState({ capabilities: { stage: { animate: { model_id: 'wan-animate-test', label: 'Wan Animate', health: 'present', missing: [], seconds: 300, kinds: ['pose'], fps: 16, frame_step: 4, size: [832, 480], approx_gb: 1, frames_max: 77, presets: ['draft', 'motion'] } },
      params: { anim_test: [{ key: 'preset', label: 'preset', help: "The model's preset.", kind: 'choice', default: 'draft' },   // K1c: AnimTestSettings' declarations
        { key: 'seed', label: 'seed', help: 'The seed of the test.', kind: 'seed', default: 0 }, { key: 'prompt_text', label: 'words', help: 'What the turn is told.', kind: 'text', default: '' }] } } as unknown as Capabilities })
    const p = prof(v({ anim_test: null } as never))
    useStory.setState({ profiles: [p], profileId: 'prf_1', versionId: 'v1', testDraft: {} })
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<AnimTestForm p={p} v={p.versions[0]} />))
    expect(host.querySelector('.model-card.active')!.getAttribute('data-model')).toBe('wan-animate-test')
    expect(host.querySelector('[data-field="preset"] button.active')!.textContent).toBe('draft')
    expect(host.querySelector<HTMLInputElement>('[data-field="window"] input')!.value).toBe('77 frames · 16 fps · 832×480')
    act(() => { [...host!.querySelectorAll<HTMLButtonElement>('[data-field="preset"] button')].find((b) => b.textContent === 'motion')!.click() })
    expect(useStory.getState().testDraft['prf_1/v1']).toEqual({ preset: 'motion', seed: 0, prompt_text: '' })
  })
})
