// One zustand store for session, project, engine, queue, models, settings, events and frame UI state (06 §8).
// Project data never lives in component state; layout memory persists per suite in localStorage (07 §1.7).
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ApiError, EventsSocket, http, onLostRead, setBackend, setMediaKey, unwrap } from '../api/client'
import type { Asset, Backend, Capabilities, EngineState, EventFrame, FetchState, HealthInfo, Job, JobOrigin, ModelEntry, ProjectInfo, QueueState, Settings, Suite, UnlistedFile } from '../api/types'
import type { Theme } from '../frame/theme'
import { discoverBackend } from '../shell/tauri'
import { DEV_HOOKS } from '../devHooks'
import { publish } from './records'
import { applyCutRanges } from '../suites/story/episode/cut'

/** A toast's one button (Undo, Play, …); a bare function passed to `toast()` is an Undo. */
export interface ToastAction { label: string; run: () => void }
export interface Toast { id: number; kind: 'info' | 'success' | 'error'; text: string; action?: ToastAction; sticky?: boolean }
export interface Banner { id: string; text: string; action?: { label: string; run: () => void }; kind?: 'info' | 'warn' | 'error' }

interface UiState {
  suite: Suite; panelOpen: boolean; inspectorOpen: boolean; dockOpen: boolean; focusMode: boolean; density: 'comfortable' | 'compact'; theme: Theme
  thumbFit: 'fit' | 'fill'; caption: 'off' | 'prompt' | 'model'                  // Settings · Catalogue (D34)
  editKeepAliveMin?: number                                                     // D69: a hidden Edit / Animate stage is released after this long
  panelWidth: number; inspectorWidth: number; dismissedBanners: string[]
  panelWidths?: Record<string, number>; inspectorWidths?: Record<string, number>   // D90 (02 §3.1): dragged widths per suite; absent = the suite's default
  imageLast?: 'generate' | 'edit'                                              // D95 (IM1): the Image tab returns to the mode last open under it (Make or Edit)
  dockTab?: 'queue' | 'bin'                                                     // D95 (AN1, 04 C1): the Dock shows the render queue or the Bin
  animateLast?: 'animate' | 'stage' | 'final'                                  // D95 (AN1) → D121: the Animate tab returns to the level last open (Performance, Clay or Final)
  pick?: BinPick | null                                                        // a pick started from a panel (the author, 2026-10-22): the Bin's tiles show its button top right
  graph?: boolean                                                              // RC1 (D96): Animate's Graph — the shot's recipe over the mode's viewer
}

/** A pick started from a panel's button ("Add image plane…", "Set from an image…"): the Bin verb it stands for, the command whose icon the
 *  tiles' corner button carries, the label the button says. The corner click runs the verb and ends the pick; ✕ in the Bin's bar or a suite change ends it too. */
export interface BinPick { verb: string; cmd: string; label: string }

export interface SessionState {
  backend: Backend | null; backendError: string | null; wsStatus: 'open' | 'closed'
  health: HealthInfo | null; project: ProjectInfo | null; recents: string[]
  engine: EngineState | null; queue: QueueState | null; jobs: Record<string, Job>; previews: Record<string, string>
  models: ModelEntry[]; unlisted: UnlistedFile[]; fetches: Record<string, FetchState>
  settings: Settings | null; capabilities: Capabilities | null
  events: EventFrame[]; toasts: Toast[]; settingsOpen: boolean; projectDialog: 'new' | 'open' | null; helpOpen: boolean
  ask: AskRequest | null                                   // in-app confirm / prompt (07 §1: no native dialogs)
  ui: UiState
  selectedModel: string | null
  init: () => Promise<void>
  refreshAll: () => Promise<void>
  setSuite: (s: Suite) => void
  setUi: (patch: Partial<UiState>) => void
  openProject: (path: string) => Promise<void>
  createProject: (path: string, name: string) => Promise<void>
  closeProject: () => Promise<void>
  submitJob: (recipe: Record<string, unknown>, origin?: JobOrigin) => Promise<Job[]>
  cancelJob: (id: string) => Promise<void>
  releaseJob: (id: string) => Promise<void>
  deleteJob: (id: string) => Promise<void>
  pauseQueue: (paused: boolean) => Promise<void>
  engineAction: (action: 'start' | 'stop' | 'restart' | 'free') => Promise<void>
  scanModels: () => Promise<void>
  fetchModel: (id: string) => Promise<void>
  verifyModel: (id: string) => Promise<{ sha256: string; matches_ledger: boolean | null }>
  saveSettings: (patch: Partial<Settings> | Record<string, unknown>) => Promise<void>
  toast: (text: string, kind?: Toast['kind'], action?: (() => void) | ToastAction) => void
  askConfirm: (o: AskOptions) => Promise<boolean>
  askText: (o: AskOptions) => Promise<string | null>
  resolveAsk: (value: string | boolean | null | Record<string, string>) => void
  dismissToast: (id: number) => void
  dismissBanner: (id: string) => void
  openSettings: (open: boolean) => void
  setProjectDialog: (d: 'new' | 'open' | null) => void
  setHelp: (open: boolean) => void
  modelsSheet: ModelsSheetState | null                     // D90 (02 §7): Models & engine is a sheet in ☰, not a suite
  openModels: (o?: ModelsSheetState) => void
  closeModels: () => void
  selectModel: (id: string | null) => void
  banners: () => Banner[]
}

/** D90 (02 §7): which tab of Models & engine opens, and whether the roster shows only the missing weights (every Fetch link does). */
export interface ModelsSheetState { tab?: 'roster' | 'engine'; missing?: boolean }

export interface AskChoice { key: string; label: string; value: string; options: { value: string; label: string; hint?: string }[] }   // RS6e: a confirm's choices, each preset
export interface AskOptions { title: string; text?: string; initial?: string; placeholder?: string; okLabel?: string; danger?: boolean; allowEmpty?: boolean; check?: string; checkOn?: boolean; multiline?: boolean; choices?: AskChoice[] }   // W2: multiline — a long text (the synopsis), Ctrl+Enter confirms   // allowEmpty: an empty answer is one (D123's lens: MoGe reads it); D125: a confirm's one checkbox
export interface AskRequest extends AskOptions { kind: 'confirm' | 'prompt'; resolve: (v: string | boolean | null | Record<string, string>) => void }

let socket: EventsSocket | null = null
let toastSeq = 1

/** `/capabilities` taken in: the store's copy and the cut's strip and grade ranges (U7c) — every reader of a fresh copy goes through here
 *  (review K84: the settings' reload skipped the ranges). */
function applyCapabilities(set: (p: Partial<SessionState>) => void, capabilities: Capabilities): void {
  set({ capabilities })
  if (capabilities.cut) applyCutRanges(capabilities.cut.strip as Record<string, [number, number]>, capabilities.cut.grade as Record<string, [number, number]>)   // U7c
}
/** `/capabilities` read again and taken in. */
async function loadCapabilities(set: (p: Partial<SessionState>) => void): Promise<void> {
  applyCapabilities(set, await unwrap(http.GET('/capabilities')))
}

/** D280 (F1): said when a read stayed lost. */
export const LOST_READ = 'Something could not be read from loom2, so what you see may be out of date. Open it again.'

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      backend: null, backendError: null, wsStatus: 'closed', health: null, project: null, recents: [], engine: null, queue: null, jobs: {}, previews: {},
      models: [], unlisted: [], fetches: {}, settings: null, capabilities: null, events: [], toasts: [], settingsOpen: false, projectDialog: null, helpOpen: false, ask: null, modelsSheet: null,
      ui: { suite: 'catalogue', panelOpen: true, inspectorOpen: true, dockOpen: false, focusMode: false, density: 'comfortable', theme: 'dark', thumbFit: 'fit', caption: 'off', panelWidth: 320, inspectorWidth: 340, dismissedBanners: [] },
      selectedModel: null,

      init: async () => {
        try {
          const b = await discoverBackend()
          setBackend(b)
          // D280 (F1): with the events socket open the server is there, so a read lost after its tries is one the screen misses: it says so, and it stays
          onLostRead(() => { if (get().wsStatus === 'open') get().toast(LOST_READ, 'error') })
          setMediaKey((await unwrap(http.GET('/session'))).media_key)      // D67: before any <img> asks for a thumbnail
          set({ backend: b, backendError: null })
        } catch (e) {
          set({ backendError: (e as Error).message })
          return
        }
        const q0 = new URLSearchParams(location.search)
        const deep = q0.get('suite') === 'animate' && q0.get('tab') === 'sequence' ? 'story' : q0.get('suite')   // 17 SY4: the Sequence tab moved to Story · Episode
        // B2 (D159): a suite named at launch lands on its layer through the router (the shell maps it), unless the hash names a place
        const goTo = (suite: Suite) => { if (location.hash) get().setSuite(suite); else void import('../frame/router').then((m) => m.navigate({ suite })) }
        if (deep && ['catalogue', 'generate', 'edit', 'animate', 'stage', 'final', 'story', 'models'].includes(deep)) goTo(deep as Suite)
        else if (get().ui.suite === 'models') set({ ui: { ...get().ui, suite: 'catalogue' } })   // D90: a remembered Models suite lands in the Catalogue
        try {
          await get().refreshAll()
        } catch (e) {                                                   // B21: a failing first fetch shows the Retry banner, not the crash overlay
          set({ backendError: (e as ApiError).detail ?? (e as Error).message })
          return
        }
        const start = get().health?.start_suite
        if (!deep && start && ['catalogue', 'generate', 'edit', 'animate', 'stage', 'final', 'story', 'models'].includes(start)) goTo(start as Suite)
        socket?.close()
        socket = new EventsSocket(
          (f) => applyEvent(f, set, get),
          ({ header, payload }) => {
            const jobId = String(header.job_id ?? '')
            const old = get().previews[jobId]
            if (old) URL.revokeObjectURL(old)
            set({ previews: { ...get().previews, [jobId]: URL.createObjectURL(payload) } })
          },
          (s) => set({ wsStatus: s }),
          ({ first, gap }) => {                                         // V65: a reconnect — the frames missed were just replayed through applyEvent …
            if (first) return
            void get().refreshAll().catch(() => undefined)              // B21: the session's own state fetched, not assumed
            publish({ type: 'resync', data: { gap } })                  // U1: the records resync (store/records.ts) …
            if (gap) get().toast('Reconnected after a gap — the lists were reloaded', 'info')   // … and after a gap (an orchestrator restart, more than its history) reload
          },
        )
        socket.connect()
      },

      refreshAll: async () => {
        const [health, project, projects, engine, settings, capabilities, models] = await Promise.all([
          unwrap(http.GET('/health')), unwrap(http.GET('/project')), unwrap(http.GET('/projects')),
          unwrap(http.GET('/engine')), unwrap(http.GET('/settings')), unwrap(http.GET('/capabilities')),
          unwrap(http.GET('/models')),
        ])
        set({ health, project, recents: projects.recents, engine, settings, models: models.items, fetches: models.fetches })
        applyCapabilities(set, capabilities)
        if (project.open) {
          const [queue, jobs] = await Promise.all([unwrap(http.GET('/queue')), unwrap(http.GET('/jobs'))])
          set({ queue, jobs: Object.fromEntries(jobs.items.map((j) => [j.id, j])) })
        } else {
          set({ queue: null, jobs: {} })
        }
      },

      setSuite: (suite) => {
        if (suite === 'models') { get().openModels({ missing: true }); return }   // D90 (02 §7): the old routes (the Fetch buttons) open the sheet on the missing weights
        set({ ui: { ...get().ui, suite, pick: null, ...(suite === 'generate' || suite === 'edit' ? { imageLast: suite } : {}), ...(suite === 'animate' || suite === 'stage' || suite === 'final' ? { animateLast: suite } : {}) } })
      },
      openModels: (o = {}) => set({ modelsSheet: { tab: o.tab ?? 'roster', missing: !!o.missing } }),
      closeModels: () => set({ modelsSheet: null }),
      setUi: (patch) => set({ ui: { ...get().ui, ...patch } }),

      openProject: async (path) => {
        const project = await unwrap(http.POST('/project/open', { body: { path } }))
        set({ project, projectDialog: null })
        await get().refreshAll()
        get().toast(`Opened ${project.name}`, 'success')
      },
      createProject: async (path, name) => {
        const project = await unwrap(http.POST('/project', { body: { path, name } }))
        set({ project, projectDialog: null })
        await get().refreshAll()
        void import('../frame/router').then((m) => m.navigate({ suite: 'story', tab: 'world' }))   // D125: a new project starts with its bible
        get().toast(`Created ${project.name}`, 'success')
      },
      closeProject: async () => {
        await unwrap(http.POST('/project/close'))
        set({ project: { open: false }, queue: null, jobs: {} })
      },

      submitJob: async (recipe, origin) => {
        const r = await unwrap(http.POST('/jobs', { body: { recipe, origin } }))
        set({ jobs: { ...get().jobs, ...Object.fromEntries(r.jobs.map((j) => [j.id, j])) } })
        return r.jobs
      },
      cancelJob: async (id) => { await unwrap(http.POST('/jobs/{job_id}/cancel', { params: { path: { job_id: id } } })) },
      releaseJob: async (id) => { await unwrap(http.POST('/jobs/{job_id}/release', { params: { path: { job_id: id } } })) },
      deleteJob: async (id) => {
        await unwrap(http.DELETE('/jobs/{job_id}', { params: { path: { job_id: id } } }))
        const jobs = { ...get().jobs }; delete jobs[id]; set({ jobs })
      },
      pauseQueue: async (paused) => { set({ queue: await unwrap(paused ? http.POST('/queue/pause') : http.POST('/queue/unpause')) }) },
      engineAction: async (action) => {
        try {
          if (action === 'free') await unwrap(http.POST('/engine/free'))
          else set({ engine: await unwrap(http.POST(action === 'start' ? '/engine/start' : action === 'stop' ? '/engine/stop' : '/engine/restart')) })
          get().toast(`Engine ${action}`, 'success')
        } catch (e) { get().toast(`Engine ${action} failed: ${(e as ApiError).detail ?? e}`, 'error') }
      },

      scanModels: async () => {
        const r = await unwrap(http.POST('/models/scan'))
        set({ models: r.items, unlisted: r.unlisted })
      },
      fetchModel: async (id) => {
        const st = await unwrap(http.POST('/models/fetch', { body: { model_id: id } }))
        set({ fetches: { ...get().fetches, [id]: st } })
      },
      verifyModel: (id) => unwrap(http.POST('/models/{model_id}/verify', { params: { path: { model_id: id } } })),
      saveSettings: async (patch) => {
        const settings = await unwrap(http.PUT('/settings', { body: patch }))
        set({ settings })
        get().toast('Settings saved', 'success')
        // D193: what a setting offers (H3's confirmation) shows at once. Review K84: the save is done once the PUT answers — the rescan and
        // the capabilities run beside each other after it, a failure of theirs said on its own, never the save's
        const after = await Promise.allSettled([get().scanModels(), loadCapabilities(set)])
        const failed = after.find((r): r is PromiseRejectedResult => r.status === 'rejected')
        if (failed) get().toast(`Settings saved, but reading what they offer failed: ${(failed.reason as ApiError)?.detail ?? failed.reason}`, 'error')
      },

      toast: (text, kind = 'info', act) => {
        const id = toastSeq++
        const action = typeof act === 'function' ? { label: 'Undo', run: act } : act
        const kept = get().toasts.filter((t) => t.text !== text || t.action)        // a repeated message replaces its older copy
        set({ toasts: [...kept, { id, kind, text, action, sticky: kind === 'error' }].slice(-3) })   // at most three on screen (review U15)
        if (kind !== 'error') setTimeout(() => get().dismissToast(id), 6000)
      },
      dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
      askConfirm: (o) => new Promise<boolean>((resolve) => { get().ask?.resolve(null); set({ ask: { ...o, kind: 'confirm', resolve: (v) => resolve(v === true || v === 'checked') } }) }),
      askText: (o) => new Promise<string | null>((resolve) => { get().ask?.resolve(null); set({ ask: { ...o, kind: 'prompt', resolve: (v) => resolve(typeof v === 'string' ? v : null) } }) }),
      resolveAsk: (value) => { const a = get().ask; set({ ask: null }); a?.resolve(value) },
      dismissBanner: (id) => set({ ui: { ...get().ui, dismissedBanners: [...get().ui.dismissedBanners, id] } }),
      openSettings: (settingsOpen) => set({ settingsOpen }),
      setProjectDialog: (projectDialog) => set({ projectDialog }),
      setHelp: (helpOpen) => set({ helpOpen }),
      selectModel: (selectedModel) => set({ selectedModel }),

      banners: () => {
        const s = get()
        const out: Banner[] = []
        if (s.backendError) out.push({ id: 'backend', kind: 'error', text: `Orchestrator unavailable: ${s.backendError}`, action: { label: 'Retry', run: () => void s.init() } })
        for (const [i, note] of (s.queue?.recovery ?? []).entries()) out.push({ id: `recovery-${i}`, kind: 'error', text: note })
        // 2026-11-17: a GPU fault or a stalled engine stopped the engine and paused the queue — the author resumes once the card is checked
        if (s.queue?.paused && s.queue.halted) out.push({ id: 'halted', kind: 'error', text: `${s.queue.halted}. Queue paused — resume once the card is checked.`, action: { label: 'Resume', run: () => void s.pauseQueue(false) } })
        else if (s.queue?.paused && s.queue.resumed_unclean) out.push({ id: 'resumed', kind: 'warn', text: 'Queue paused — resumed from last session with the interrupted job re-queued.', action: { label: 'Resume', run: () => void s.pauseQueue(false) } })
        else if (s.queue?.paused) out.push({ id: 'paused', text: 'Queue paused.', action: { label: 'Resume', run: () => void s.pauseQueue(false) } })
        if (s.engine && !s.engine.running && s.engine.last_error) out.push({ id: 'engine', kind: 'error', text: `Engine down: ${s.engine.last_error}`, action: { label: 'Restart', run: () => void s.engineAction('restart') } })
        const missing = s.models.filter((m) => m.health === 'missing' && !m.retired)
        if (missing.length && s.project?.open) out.push({ id: 'weights', kind: 'warn', text: `${missing.length} roster weight${missing.length > 1 ? 's' : ''} missing on disk.`, action: { label: 'Show the missing weights', run: () => s.openModels({ missing: true }) } })
        const free = s.project?.open ? s.project.free_space_gb : null
        if (free != null && free < 20) out.push({ id: 'disk', kind: free < 8 ? 'error' : 'warn', text: `Disk: ${free} GB free on the project drive.` })
        return out.filter((b) => !s.ui.dismissedBanners.includes(b.id) || b.kind === 'error')
      },
    }),
    { name: 'loom2.ui', partialize: (s) => ({ ui: s.ui }),
      // field by field: a layout saved before a UI field existed (e.g. theme) keeps that field's default
      merge: (persisted, current) => ({ ...current, ui: { ...current.ui, ...((persisted as { ui?: Partial<UiState> } | undefined)?.ui ?? {}) } }) },
  ),
)

/** Routes one WebSocket frame (D38: `EventFrame` is the generated union, so each case sees its own `data` type). Exported for the unit
 *  suite (D68); the app calls it only from the event socket. */
/** V67: the queue and the project fetched after a job frame — each reply is applied only when nothing newer arrived meanwhile (a later
 *  fetch, or a `queue.state` / `project.*` frame, which carries the state itself): a late reply never overwrites a newer state. */
let queueFetch = 0, projectFetch = 0
const fetchQueue = (set: (p: Partial<SessionState>) => void) => {
  const n = ++queueFetch
  void unwrap(http.GET('/queue')).then((queue) => { if (n === queueFetch) set({ queue }) }).catch(() => undefined)
}
const fetchProject = (set: (p: Partial<SessionState>) => void) => {
  const n = ++projectFetch
  void unwrap(http.GET('/project')).then((project) => { if (n === projectFetch) set({ project }) }).catch(() => undefined)
}

/** W9: what a job is, as its toast says it — by the origin's surface (a body fit, a set fill …), else its id. */
const SURFACE_LABEL: Record<string, string> = {
  body_fit: 'The body fit', anim_ref: 'A reference make', character_shell: 'The shell', prop_model: 'The 3D model', set_fit: 'The set fit',
  set_fill: 'A set fill',
  panorama: 'The picture all round', panorama_depth: 'Its depth', panorama_lens: "The photograph's lens",   // D279
  film_clip: 'The clip of a film',                                      // D287
  prop_sides: 'The framing',                                            // D282
  final_plate: 'The plate', final_layer: "A layer's performance",
  enhance_words: 'The enhanced words',                                  // D201
  frames_open: 'The Frames session', frames_remake: 'Make again here', frames_words: 'Placing the words', // FB0, FB4, FB5
}
export const jobLabel = (job: { id: string; origin?: { surface?: string | null } | null }): string =>
  SURFACE_LABEL[job.origin?.surface ?? ''] ?? `Job ${job.id.slice(4)}`

/** proto05 (D288): what the window itself shows needs no message — in the new version a finished picture appears on its wall. */
export const messages = { plain: false }

export function applyEvent(f: EventFrame, set: (p: Partial<SessionState>) => void, get: () => SessionState): void {
  const s = get()
  set({ events: [...s.events.slice(-199), f] })
  switch (f.type) {
    case 'job.created':
    case 'job.updated': {
      const job = f.data
      set({ jobs: { ...s.jobs, [job.id]: job } })
      if (f.type === 'job.updated' && ['done', 'failed', 'cancelled'].includes(job.status) && s.previews[job.id]) {   // C29: the preview's blob URL dies with the job
        URL.revokeObjectURL(s.previews[job.id]); const previews = { ...s.previews }; delete previews[job.id]; set({ previews })
      }
      if (f.type === 'job.updated' && (job.status === 'done' || job.status === 'failed')) {
        const what = jobLabel(job)                                                              // W9: the body fit, not a job id
        if (!messages.plain) s.toast(job.status === 'done' ? `${what} done in ${job.wall_s} s` : `${what} failed: ${job.error}`, job.status === 'done' ? 'success' : 'error')
        else if (job.status === 'failed') s.toast(`Not made: ${job.error}`, 'error')
        fetchQueue(set)
        fetchProject(set)
      }
      if (job.status === 'running' || job.status === 'queued') fetchQueue(set)
      break
    }
    case 'job.progress': {
      const { id, progress, text } = f.data
      const job = s.jobs[id]
      if (job) set({ jobs: { ...s.jobs, [id]: { ...job, progress, progress_text: text } } })
      break
    }
    case 'job.deleted': { const jobs = { ...s.jobs }; delete jobs[f.data.id]; set({ jobs }); break }
    case 'queue.state': queueFetch++; set({ queue: f.data }); break          // V67: the state itself — a fetch in flight is stale now
    case 'engine.state': set({ engine: { ...(s.engine ?? {}), ...f.data } }); break
    case 'model.fetch': {
      const st = f.data
      set({ fetches: { ...s.fetches, [st.model_id]: st } })
      if (st.status === 'done') { s.toast(`Fetched ${st.name}`, 'success'); void s.scanModels() }
      if (st.status === 'failed') s.toast(`Fetch failed: ${st.error}`, 'error')
      break
    }
    case 'project.opened': projectFetch++; set({ project: f.data }); break   // V67: as for the queue
    case 'project.closed': projectFetch++; set({ project: { open: false } }); break
    default: publish(f)                                               // U1 (D157): the records' frames (store/records.ts owns the fan-out)
  }
}

export const selectRunningJob = (s: SessionState): Job | null => (s.queue?.running ? s.jobs[s.queue.running] ?? null : null)
export const selectJobsByStatus = (s: SessionState) => {
  const all = Object.values(s.jobs).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  return { running: all.filter((j) => j.status === 'running'), queued: all.filter((j) => j.status === 'queued'), recent: all.filter((j) => ['done', 'failed', 'cancelled'].includes(j.status)) }
}
export type { Asset }

/** The frames whose `type` can be one of T (an `asset.*` frame's type is itself a union). */
type FrameOf<T extends EventFrame['type'], F = EventFrame> = F extends { type: infer U } ? ([Extract<U, T>] extends [never] ? never : F) : never
/** D66: subscribe to WebSocket frames of the given types (album pages patch their records on `group.changed` and `asset.*`). Every frame
 *  lands in `events` with one `set` before it is routed, and zustand calls listeners synchronously, so the newest entry is the frame. */
export function onEvents<T extends EventFrame['type']>(types: readonly T[], cb: (f: FrameOf<T>) => void): () => void {
  return useSession.subscribe((s, prev) => {
    if (s.events === prev.events) return
    const f = s.events[s.events.length - 1]
    if (f && (types as readonly string[]).includes(f.type)) cb(f as FrameOf<T>)
  })
}

/** In-app confirm (resolves false when cancelled) and text prompt (null when cancelled) — the only dialogs besides OS file pickers. */
export const askConfirm = (o: AskOptions): Promise<boolean> => useSession.getState().askConfirm(o)
export const askText = (o: AskOptions): Promise<string | null> => useSession.getState().askText(o)
/** D125: a confirm with one checkbox (`o.check`) — null when cancelled, else whether the box was ticked. */
export const askConfirmCheck = (o: AskOptions & { check: string }): Promise<{ checked: boolean } | null> =>
  new Promise((resolve) => { const s = useSession.getState(); s.ask?.resolve(null); useSession.setState({ ask: { ...o, kind: 'confirm', resolve: (v) => resolve(v === true || v === 'checked' ? { checked: v === 'checked' } : null) } }) })

/** RS6e (D197 G2): a confirm with choices (`o.choices`, each preset to its value) — null when cancelled, else what each was left at. */
export const askConfirmChoose = (o: AskOptions & { choices: AskChoice[] }): Promise<Record<string, string> | null> =>
  new Promise((resolve) => { const s = useSession.getState(); s.ask?.resolve(null); useSession.setState({ ask: { ...o, kind: 'confirm', resolve: (v) => resolve(v && typeof v === 'object' ? v : null) } }) })

if (DEV_HOOKS) {                                                       // dev: the headed check switches suites and feeds event frames (D69 release)
  const w = window as unknown as { __loom2Session?: typeof useSession; __loom2ApplyEvent?: (f: EventFrame) => void }
  w.__loom2Session = useSession
  w.__loom2ApplyEvent = (f) => applyEvent(f, useSession.setState, useSession.getState)
}
