// D265 (proto04_UI UQ7, "close to bin, as every image generated can be accessed there"): Edit — the image editor's own tab, right after the
// Bin. A Bin picture's *Open in Edit*, ☰ › *New document…*, a frame or a key sent to Edit open here; the editor is World's (the same parts:
// its tools, canvas and Inspector), only the host is new. An entity's picture is still edited in World's Edit mode (it saves into the
// entity's bin with a role); here an edit saves beside the picture it opened, or into Imports.
import { lazy, useEffect } from 'react'
import { CommandButton } from '../../frame/CommandButton'
import { useSession } from '../../store/session'
import { NoProject } from '../NoProject'
import { Part } from '../Part'
import { useWorld } from '../world/worldStore'
import '../world/world.css'

const EditColumn = lazy(() => import('../world/WorldEdit').then((m) => ({ default: m.WorldEditColumn })))
const EditCentre = lazy(() => import('../world/WorldEdit').then((m) => ({ default: m.WorldEditCentre })))
const EditInspector = lazy(() => import('../world/WorldEdit').then((m) => ({ default: m.WorldEditInspector })))

export function EditLayer() {
  const project = useSession((s) => s.project)
  useEffect(() => {                                                       // an edit here is a free one: saved beside its picture, else into Imports
    if (!useWorld.getState().free) useWorld.setState({ free: { id: '', home: null, name: 'imports' } })
  }, [])
  if (!project?.open) return <div className="w-layer"><section className="w-centre wide"><NoProject /></section></div>
  return (
    <div className="w-layer e-edit-layer" data-testid="edit-layer">
      <nav className="w-rail" aria-label="Edit"><CommandButton id="global.start.newDocument" /><CommandButton id="global.suite.catalogue" /></nav>
      <section className="w-left"><div className="w-panel"><Part label="Edit" quiet="line"><EditColumn /></Part></div></section>
      <section className="w-centre"><Part label="Edit" fallback={<div className="w-empty">Loading the editor…</div>}><EditCentre host="edit" /></Part></section>
      <Part label="Edit" quiet="hide" fallback={<aside className="w-insp" />}><EditInspector /></Part>
    </div>
  )
}
