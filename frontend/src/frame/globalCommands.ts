// Global commands (07 §4): the dock, settings, help, the command palette. The layer tabs (Ctrl+1–7) are registered here so the help
// overlay lists them.
import { Boxes, Clapperboard, FilePlus, Film, FolderOpen, FolderPlus, HardDriveDownload, Images, Info, Keyboard, Layers, LayoutGrid, Menu, NotebookPen, PanelBottom, PenTool, RefreshCw, Rocket, Settings, Shapes } from 'lucide-react'
const CircleHelp = Info
import { askText, selectMissingWeights, useSession } from '../store/session'
import { registerCommands } from './commands'
import { openWith } from './openWith'
import { usePalette } from './CommandSearch'
import { navigate, setEditHost, type Layer } from './router'
import { useLayer } from '../ui2/layers'

const s = () => useSession.getState()
/** U1 (D157): the four tabs and Ctrl+1–4 are the shell's layers. B2 (D159): the ids are the old tabs' (Story · Image · Animate · Catalogue),
 *  so a key remapped under them stays. */
const openLayer = (l: Layer) => useLayer.getState().setLayer(l)

registerCommands([
  { id: 'global.palette', scope: 'global', label: 'Search commands', icon: Keyboard, keys: 'Ctrl+K', placement: ['topbar'], run: () => usePalette.getState().toggle() },   // K9e: the top bar's search box
  { id: 'global.contextMenu', scope: 'global', label: 'Open the menu of the focused item', icon: Menu, keys: 'Shift+F10', alt: ['ContextMenu'], placement: ['context'],
    hint: 'a right-click does the same', run: () => void import('./useKeyboardMap').then((m) => m.openContextMenuAtFocus()) },   // D72: was a key in useKeyboardMap only
  { id: 'global.help', scope: 'global', label: 'Keyboard map and commands', icon: CircleHelp, keys: '?', placement: ['topbar'], run: () => s().setHelp(!s().helpOpen) },
  { id: 'global.settings', scope: 'global', label: 'Settings…', icon: Settings, keys: 'Ctrl+,', placement: ['rail', 'topbar'], run: () => s().openSettings(true) },
  { id: 'global.dock', scope: 'global', label: 'Toggle dock', icon: PanelBottom, keys: '`', placement: ['topbar', 'dock'], run: () => s().setUi({ dockOpen: !s().ui.dockOpen }) },
  { id: 'global.density', scope: 'global', label: 'Toggle density', icon: LayoutGrid, placement: ['topbar'], run: () => s().setUi({ density: s().ui.density === 'compact' ? 'comfortable' : 'compact' }) },
  { id: 'global.refresh', scope: 'global', label: 'Refresh state', icon: RefreshCw, placement: ['topbar'], run: () => void s().refreshAll() },
  // U1 (D157): the layers; D261 (proto04_UI UQ1): keyed Ctrl+1–7 in the tabs' order — World · Story · Clay · Post · Frames · Episode · Bin
  // (the old chords cannot stay as alternates: each is another tab's key now). Models & engine is a sheet in ☰
  { id: 'global.suite.story', scope: 'global', label: 'World', keys: 'Ctrl+1', placement: ['topbar'], run: () => openLayer('world') },
  { id: 'global.suite.image', scope: 'global', label: 'Story', keys: 'Ctrl+2', placement: ['topbar'], run: () => openLayer('shots') },
  { id: 'global.suite.clay', scope: 'global', label: 'Clay', icon: Shapes, keys: 'Ctrl+3', placement: ['topbar'], run: () => openLayer('clay') },   // C0 (D181)
  { id: 'global.suite.post', scope: 'global', label: 'Post', icon: Layers, keys: 'Ctrl+4', placement: ['topbar'], run: () => openLayer('post') },   // PO0 (D204)
  { id: 'global.suite.frames', scope: 'global', label: 'Frames', icon: Film, keys: 'Ctrl+5', placement: ['topbar'], run: () => openLayer('frames') },   // FB0 (D222)
  { id: 'global.suite.animate', scope: 'global', label: 'Episode', keys: 'Ctrl+6', placement: ['topbar'], run: () => openLayer('episode') },
  { id: 'global.suite.catalogue', scope: 'global', label: 'Bin', icon: Images, keys: 'Ctrl+7', placement: ['topbar'], run: () => openLayer('bin') },
  { id: 'global.suite.stage', scope: 'global', label: 'Clay · the scene', icon: Shapes, placement: ['toolbar'], run: () => navigate({ suite: 'stage' }) },   // From a stage's *Edit the stage*: Clay's Scenes
  { id: 'global.suite.models', scope: 'global', label: 'Models & engine…', icon: Boxes, placement: ['topbar'], run: () => s().openModels() },
  { id: 'global.models.missing', scope: 'global', label: 'Missing weights…', icon: HardDriveDownload, placement: ['topbar'], when: () => selectMissingWeights(s()).length > 0,   // D312: an icon, not a bar
    why: () => 'every model file is on the disk', run: () => s().openModels({ missing: true }) },
  // D262 (proto04_UI UQ4): Start — the ways into a project as tiles (opened by itself on an empty project)
  { id: 'global.start.sheet', scope: 'global', label: 'Start…', icon: Rocket, placement: ['topbar'], when: () => !!s().project?.open,
    hint: 'the ways into the project: a picture, an entity, files, a shot from a scene, a picture or a clip',
    run: () => void import('../ui2/StartSheet').then((m) => m.useStart.getState().set(true)) },
  // D71 (P15): quick actions — the empty states' cards, the app menu and the palette
  { id: 'global.project.new', scope: 'global', label: 'New project…', icon: FolderPlus, placement: ['topbar', 'toolbar'], run: () => s().setProjectDialog('new') },
  { id: 'global.project.notes', scope: 'global', label: 'Notes…', icon: NotebookPen, placement: ['topbar'], when: () => !!s().project?.open,   // W2 (D157 Q1): the synopsis
    hint: "the project's synopsis — the story in a few paragraphs, for you (no picture reads it)",
    run: () => void import('../suites/story/storyStore').then(async ({ useStory }) => {
      const st = useStory.getState()
      if (!st.world) await st.load()
      const w = useStory.getState().world
      if (!w) return
      const text = await askText({ title: 'Notes · the synopsis', initial: w.synopsis, multiline: true, allowEmpty: true, okLabel: 'Keep',
        placeholder: 'The story in a few paragraphs — who, what they want, what stands in the way, how it ends' })
      if (text === null || text === w.synopsis) return
      useStory.getState().edit({ synopsis: text })
      await useStory.getState().flush()
    }) },
  { id: 'global.project.open', scope: 'global', label: 'Open a project…', icon: FolderOpen, placement: ['topbar', 'toolbar'], run: () => s().setProjectDialog('open') },
  { id: 'global.start.newDocument', scope: 'global', label: 'New document', icon: FilePlus, placement: ['toolbar', 'topbar'], when: () => !!s().project?.open,   // D95 (UX0 #3): also in ☰
    run: () => { setEditHost('edit'); void import('../ui2/world/worldStore').then((w) => w.useWorld.setState({ free: { id: '', home: null, name: 'imports' } }))   // D265: in the Edit tab, saved to Imports
      void openWith(null, { suite: 'edit' }).then(() => import('../suites/edit/editorStore')).then((m) => m.useEditor.getState().newDocument(1920, 1080)) } },
  { id: 'global.suite.edit', scope: 'global', label: 'Edit', icon: PenTool, keys: 'Ctrl+8', placement: ['topbar'], run: () => openLayer('edit') },   // D265: the editor's tab, after the Bin
  // D259 (proto04_UI WF2): was *Animate from an image* — it opened the Bin with a verb its menu lacked; now a pick in the Dock's Bin whose
  // picture becomes a new shot's still, the shot opened in Clay › Draft (*From a still* makes the clip)
  { id: 'global.start.animate', scope: 'global', label: 'A shot from a picture…', icon: Clapperboard, placement: ['toolbar'], when: () => !!s().project?.open,
    hint: 'pick a picture or a clip in the Bin: a new shot starts from it, opened in Clay › Draft',
    run: () => { s().setUi({ dockTab: 'bin', dockOpen: true, pick: { verb: 'shot.new', cmd: 'global.start.animate', label: 'A new shot from it' } }); s().toast('Pick a picture or a clip in the Bin below (its corner button, or double-click)', 'info') } },
])
