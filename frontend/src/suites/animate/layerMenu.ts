// PO0 (D204): the compositor's layer menu — shared by the timeline's lanes (FinalViewer) and the Inspector's head (FinalEditor).
import { sep, type MenuItem } from '../../frame/commands'
import { useComposition, type CompLayer } from './compositionStore'
import { askText, useSession } from '../../store/session'

const cp = () => useComposition.getState()

/** PO2b (D204, S2): the solids' colours offered — a name and its hex; *Another colour…* asks for one. */
export const SOLID_COLOURS: [string, string][] = [['Black', '#000000'], ['White', '#ffffff'], ['Grey', '#808080'], ['Night blue', '#0b1a33'], ['Warm amber', '#c8862a']]

/** PO2b (D204, proto02 08 S2 · R4): *Add layer* — right above the picked layer (the top when none): an adjustment layer, a solid, a still or a
 *  clip of the Bin (its newest, by name), a duplicate of the picked layer. The Bin's list is read as the menu opens (the next one shows what came). */
export function addLayerMenu(): MenuItem[] {
  const st = cp()
  void st.loadBinRecent()
  const pics = st.binRecent.filter((b) => b.kind === 'image'), clips = st.binRecent.filter((b) => b.kind === 'video')
  return [
    { cmd: 'anim.final.layer.adjustment' }, { cmd: 'anim.final.grade' },
    { label: 'Solid', items: [...SOLID_COLOURS.map(([n, hex]): MenuItem => ({ label: n, run: () => { void cp().addLayer('solid', { color: hex, name: `${n} solid` }) } })), sep,
      { label: 'Another colour…', run: () => { void askText({ title: 'A solid of another colour', text: 'Its colour as #rrggbb.', initial: '#203040', placeholder: '#rrggbb' })
        .then((v) => { const hex = (v ?? '').trim(); if (/^#[0-9a-fA-F]{6}$/.test(hex)) void cp().addLayer('solid', { color: hex, name: 'Solid' }); else if (v) useSession.getState().toast('A colour is #rrggbb', 'info') }) } }] },
    { label: 'From the Bin', items: [{ heading: 'pictures' }, ...(pics.length ? pics.map((b): MenuItem => ({ label: b.label, run: () => { void cp().addLayer('still', { asset_id: b.id }) } })) : [{ label: 'none yet', disabled: true, run: () => {} }]),
      { heading: 'clips' }, ...(clips.length ? clips.map((b): MenuItem => ({ label: b.label, run: () => { void cp().addLayer('clip', { asset_id: b.id }) } })) : [{ label: 'none yet', disabled: true, run: () => {} }])] },
    sep, { cmd: 'anim.final.layer.duplicate' },
  ]
}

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
    { label: 'Add above', items: addLayerMenu() }, sep,
    { label: 'Open in Frames', items: [{ cmd: 'anim.final.frames.below' }, { cmd: 'anim.final.frames.layer' }] }, sep,   // FB0 (D222)
    { cmd: 'anim.final.key.position' }, { cmd: 'anim.final.key.opacity' }, sep,
    { cmd: 'anim.final.mask.rect' }, { cmd: 'anim.final.mask.ellipse' }, { cmd: 'anim.final.mask.poly' }, { cmd: 'anim.final.mask.layer' }, { cmd: 'anim.final.mask.object' },
    { cmd: 'anim.final.mask.track' }, { cmd: 'anim.final.mask.view' }, sep,
    { cmd: 'anim.final.trimIn' }, { cmd: 'anim.final.trimOut' }, { cmd: 'anim.final.before' }, { cmd: 'anim.final.compare.wipe' }, { cmd: 'anim.final.compare.side' }, { cmd: 'anim.final.compare.diff' }, { cmd: 'anim.final.pass.run' }, { cmd: 'anim.final.proc.again' }, { cmd: 'anim.final.proc.remove' }, sep,
    { cmd: 'anim.final.undo' }, { cmd: 'anim.final.redo' },
  ]
}
