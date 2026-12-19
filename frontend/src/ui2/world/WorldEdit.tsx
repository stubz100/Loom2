// U3c (D157, proto01_UI2 03 §4): Edit, the same editor, on a creation of the entity's bin. Image's editor is mounted as it is (its column,
// strip, canvas and Inspector); it opens the selected creation (`openFromAsset` navigates to Edit, and the router keeps the World layer — so
// the editor's keys, paste and autosave come alive with it). Saving writes a new creation into the same bin, as a candidate, a reference
// or the hero. Loaded lazily: the editor's Pixi code stays out of World until Edit is asked for.
import { CommandButton } from '../../frame/CommandButton'
import '../../suites/edit/editCommands'                                         // FB3: Put back into Frames is Edit's command
import { EditSuite } from '../../suites/edit/EditSuite'
import { useEditor } from '../../suites/edit/editorStore'
import { saveIntoBin } from './editSave'
import { saveBeside } from './editAnywhere'
import { useWorld } from './worldStore'

export function WorldEditColumn() {
  return <EditSuite.Panel tab="tools" />
}

/** `host`: D265 — the Edit tab hosts it too; there a free edit goes back to the Bin, not to World's Sketches. */
export function WorldEditCentre({ host = 'world' }: { host?: 'world' | 'edit' }) {
  const doc = useEditor((s) => s.doc)
  const saving = useEditor((s) => s.saving)
  const dirty = useEditor((s) => s.docDirty)
  const free = useWorld((s) => s.free)
  const mark = dirty ? ' •' : ''                                                    // B2a: Edit's own foot — the unsaved mark, the exports, Close
  const frames = (doc as unknown as { meta?: { frames?: { frame: number } } } | null)?.meta?.frames   // FB3 (D222): a frame of a Frames session — it goes back there
  const key = (doc as unknown as { meta?: { shot_key?: { frame: number } } } | null)?.meta?.shot_key        // D246 (KY2): a shot key — it goes back to its key
  return (
    <div className="w-edit" data-testid="world-edit">
      <div className="strip w-edit-strip"><EditSuite.Strip /></div>{/* the frame's strip row (frame.css), as the old shell hosts it */}
      <div className="w-edit-stage"><EditSuite.Stage /></div>
      {doc && <div className="w-edit-foot">
        {key ? <CommandButton id="edit.shotKey.back" text label={`Use as the key's picture (frame ${key.frame}) and back to Clay ▶${mark}`} />
          : frames ? <CommandButton id="edit.frames.putBack" text label={`Put back into Frames (frame ${frames.frame}) ▶${mark}`} />
          : free
          ? <button className="primary" disabled={saving} title={`a new version, beside the picture in bin/${free.name}`} onClick={() => void saveBeside()}>{saving ? 'Saving…' : `Save beside it${mark}`}</button>
          : <><button className="primary" disabled={saving} onClick={() => void saveIntoBin('candidate')}>{saving ? 'Saving…' : `Save into the bin${mark}`}</button>
            <CommandButton id="world.edit.saveReference" text /><CommandButton id="world.edit.saveHero" text /></>}
        <CommandButton id="edit.exportPng" text /><CommandButton id="edit.exportPsd" text /><CommandButton id="edit.close" text />
        {!frames && !key && (host === 'edit' ? <CommandButton id="global.suite.catalogue" text label="Back to the Bin" /> : <CommandButton id="world.mode.make" text label={free ? 'Back to the Sketches' : undefined} />)}
      </div>}
    </div>
  )
}

export function WorldEditInspector() {
  return <aside className="w-insp edit"><EditSuite.Inspector /></aside>
}
