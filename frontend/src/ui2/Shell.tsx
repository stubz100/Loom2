// U1 (D157, proto01_UI2 02 §5, 07 §1): the new shell — a second entry of the same frontend (`?ui=2`) on the same records. In U1 it is the
// frame only: the top bar with the four layer tabs, the layer's place, the dock and the frame's services (toasts, menus, the palette, the
// dialogs, the keyboard map). The layers fill in from U3 (World), U4–U6 (Shots), U7 (Episode) and U8 (the Bin).
import { useEffect } from 'react'
import { useSession } from '../store/session'
import { AskDialog } from '../frame/AskDialog'
import { LicencePrompt } from '../frame/LicencePrompt'
import { Banner } from '../frame/Banner'
import { runCommand } from '../frame/commands'
import { ContextMenuHost } from '../frame/ContextMenu'
import { Dock } from '../frame/Dock'
import { ErrorBoundary } from '../frame/ErrorBoundary'
import { HelpOverlay } from '../frame/HelpOverlay'
import { ModelsSheet } from '../frame/ModelsSheet'
import { CopyShotsSheet } from './shots/CopyShotsSheet'
import { MeshSheet } from './bin/MeshSheet'
import { SetImageSheet } from '../suites/stage/SetImageSheet'
import { ProjectDialog } from '../frame/ProjectDialog'
import { SettingsModal } from '../frame/SettingsModal'
import { applyTheme } from '../frame/theme'
import { Toasts } from '../frame/Toasts'
import { TopBar } from '../frame/TopBar'
import { useKeyboardMap } from '../frame/useKeyboardMap'
import { FRAMES_AFTER, followNavigation, LAYERS, useLayer } from './layers'
import type { Layer } from '../frame/router'
import { EpisodeLayer } from './episode/EpisodeLayer'
import { MultishotSheet } from './episode/MultishotSheet'
import { BinLayer } from './bin/BinLayer'
import { ShotsLayer } from './shots/ShotsLayer'
import { ClayLayer } from './clay/ClayLayer'
import { PostLayer } from './post/PostLayer'
import { FramesLayer } from './frames/FramesLayer'
import { WorldLayer } from './world/WorldLayer'
import { KeyHosts } from '../frame/keyHosts'
import { AngleSheet } from '../suites/generate/AngleTab'
// B2 (D159): commands register at import (D32: the help, the menus, the palette and the keys list them before a part is opened) — the old
// registry loaded Animate's and the Catalogue loaded Story's; the layers' parts load lazily, so the shell loads both
import '../suites/animate/animateCommands'
import '../suites/story/storyCommands'
import './clay/clayCommands'                                                 // C0 (D181): Clay's verbs, in reach from World's readiness too
import '../frame/frame.css'
import './shell.css'

// D69: Edit's code (and its commands) loads on the first idle moment after startup, so the first Open in Edit does not wait for the chunk
{
  const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 200))
  idle(() => void import('../suites/edit/EditSuite').catch(() => undefined))
}

/** The layer tabs — each the global command its key runs (Ctrl+1–6), so the tab, the key, the palette and the help list agree. */
const TAB_CMD: Record<Layer, string> = { world: 'global.suite.story', clay: 'global.suite.clay', post: 'global.suite.post', frames: 'global.suite.frames', shots: 'global.suite.image',
  episode: 'global.suite.animate', bin: 'global.suite.catalogue' }
/** FB0 (D222): the tabs in the order of the work — Frames right after Post — whatever their keys. */
const tabOrder = (): typeof LAYERS => { const rest = LAYERS.filter((l) => l.id !== 'frames'); const at = rest.findIndex((l) => l.id === FRAMES_AFTER) + 1
  return [...rest.slice(0, at), ...LAYERS.filter((l) => l.id === 'frames'), ...rest.slice(at)] }
function LayerTabs() {
  const layer = useLayer((s) => s.layer)
  return <>{tabOrder().map((l) => (
    <button key={l.id} className={`tab${layer === l.id ? ' active' : ''}`} onClick={() => runCommand(TAB_CMD[l.id])} title={`${l.label} (Ctrl+${l.key})`} data-layer={l.id}>
      {l.label}<kbd>Ctrl+{l.key}</kbd>
    </button>
  ))}</>
}

/** Each layer's name (the main region's label). */
const NAME: Record<string, string> = { world: 'World', clay: 'Clay', post: 'Post', frames: 'Frames', shots: 'Story', episode: 'Episode', bin: 'Bin' }

export function Shell() {
  const init = useSession((s) => s.init)
  const ui = useSession((s) => s.ui)
  const settingsOpen = useSession((s) => s.settingsOpen)
  const projectDialog = useSession((s) => s.projectDialog)
  const helpOpen = useSession((s) => s.helpOpen)
  const layer = useLayer((s) => s.layer)
  useKeyboardMap()
  useEffect(() => { void init() }, [init])
  useEffect(() => followNavigation(), [])
  useEffect(() => { void import('./deepLinks').then((m) => m.followDeepLink()) }, [])   // B2a: ?suite=edit&tool=…&ai=…&asset=… opens World's Edit
  useEffect(() => { document.body.classList.toggle('density-compact', ui.density === 'compact') }, [ui.density])
  useEffect(() => { applyTheme(ui.theme) }, [ui.theme])
  const name = NAME[layer]
  return (
    <div className="frame ui2" data-layer={layer}>
      <TopBar tabs={<LayerTabs />} />
      <Banner />
      <main className="ui2-layer filled" aria-label={name}>
        <ErrorBoundary key={layer} label={name}>{layer === 'world' ? <WorldLayer /> : layer === 'clay' ? <ClayLayer /> : layer === 'post' ? <PostLayer /> : layer === 'frames' ? <FramesLayer /> : layer === 'shots' ? <ShotsLayer /> : layer === 'episode' ? <EpisodeLayer /> : <BinLayer />}</ErrorBoundary>{/* B2a: a layer that fails says so; the shell stays */}
      </main>
      <Dock />
      <Toasts />
      <ContextMenuHost />
      {settingsOpen && <SettingsModal />}
      {projectDialog && <ProjectDialog mode={projectDialog} />}
      {helpOpen && <HelpOverlay />}
      <ModelsSheet />
      <AngleSheet />{/* B2a (D82): New angle… from the Bin */}
      <CopyShotsSheet />{/* RS7d (D225): Copy to other shots… */}
      <MultishotSheet />{/* KY5 (D251): Make in one pass… from Episode's Finals */}
      <MeshSheet />{/* RS9 (A13): the Bin's Make a 3D prop… */}
      <SetImageSheet onMake={(a, b) => void import('../suites/stage/stageStore').then((m) => m.useStage.getState().makeImageSet(a, b))} />{/* RS9 (A18) */}
      <AskDialog />
      <LicencePrompt />{/* D199: asked once at startup */}
      <KeyHosts />
    </div>
  )
}
