// PO0 (D204): the compositor's layer menu — shared by the timeline's lanes (FinalViewer) and the Inspector's head (FinalEditor).
import { sep, type MenuItem } from '../../frame/commands'
import { useComposition, type CompLayer } from './compositionStore'

const cp = () => useComposition.getState()

/** D118 (AE4b) → PO0 (D204): a layer's right-click menu — on its lane and on the Inspector's head; the registry's commands act on the selected
 *  layer (the caller selects it first). A spoken line's: its ends and Remove. */
export function layerMenu(l: CompLayer): MenuItem[] {
  const st = cp()
  if (st.audioOf(l.id)) return [{ cmd: 'anim.final.trimIn' }, { cmd: 'anim.final.trimOut' }, sep, { label: 'Remove the line', danger: true, run: () => { void cp().removeAudio(l.id) } }]
  const layers = st.layers
  const on = (k: string) => !!l.switches[k]
  return [
    { cmd: 'anim.final.layer.hide', label: on('video') ? 'Hide the layer' : 'Show the layer' }, { cmd: 'anim.final.layer.solo', label: on('solo') ? 'Solo off' : 'Solo' },
    { cmd: 'anim.final.layer.lock', label: on('locked') ? 'Unlock' : 'Lock' }, sep,
    { cmd: 'anim.final.layer.up' }, { cmd: 'anim.final.layer.down' },
    { label: 'To the front', run: () => { void cp().arrange(l.id, 'front') }, disabled: l.index === 1 },
    { label: 'To the back', run: () => { void cp().arrange(l.id, 'back') }, disabled: l.index === layers.length }, sep,
    { cmd: 'anim.final.key.position' }, { cmd: 'anim.final.key.opacity' }, sep,
    { cmd: 'anim.final.mask.rect' }, { cmd: 'anim.final.mask.ellipse' }, { cmd: 'anim.final.mask.poly' }, { cmd: 'anim.final.mask.layer' }, { cmd: 'anim.final.mask.object' },
    { cmd: 'anim.final.mask.track' }, { cmd: 'anim.final.mask.view' }, sep,
    { cmd: 'anim.final.trimIn' }, { cmd: 'anim.final.trimOut' }, { cmd: 'anim.final.before' }, { cmd: 'anim.final.pass.run' }, { cmd: 'anim.final.proc.again' }, { cmd: 'anim.final.proc.remove' }, sep,
    { cmd: 'anim.final.undo' }, { cmd: 'anim.final.redo' },
  ]
}
