// D278 (KY7): the pictures of a Clip from references node, in the Inspector — each with its number, its name and its place in the words; added by
// a drop, from the Bin or from World. Every change is made on the node as it stands when its turn comes, so a name typed and a picture moved at
// once both hold.
import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, FolderOpen, Globe, Quote, X } from 'lucide-react'
import { api } from '../../api/client'
import type { GraphNode, ParamCaps } from '../../api/types'
import { MenuButton } from '../../frame/CommandButton'
import type { MenuItem } from '../../frame/commands'
import { showMenu } from '../../frame/ContextMenu'
import { onlyAssets, useDropTarget } from '../../frame/drag'
import { refDrop } from '../../frame/dropRules'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import { useSession } from '../../store/session'
import { askPicture } from '../../suites/stage/surfacePick'
import { profilesForMentions, useStory } from '../../suites/story/storyStore'
import { split, useG } from './draftStore'
import { addPictures, calls, movePicture, namePicture, putTag, readClip, removePicture, tagOf, worldPictures, type RefClip, type RefPicture } from './refPictures'

const CLASSES = [['character', 'Characters'], ['prop', 'Props'], ['place', 'Places']] as const

export function ClipReferences({ d, node, flat }: { d: ParamCaps; node: GraphNode; flat: string }) {
  const S = useG()
  const max = useSession((s) => s.capabilities?.i2v?.references?.max) ?? 9
  const profiles = useStory((s) => s.profiles)
  const clip = readClip(node.props as Record<string, unknown>)
  const [names, setNames] = useState<Record<string, string>>({})
  const caret = useRef<number | null>(null)
  const change = (f: (c: RefClip) => RefClip) => {
    const { path, id } = split(flat)
    return S.getState().edit((nodes) => {
      const n = nodes.find((x) => x.id === id)
      if (!n) return
      const p = n.props as Record<string, unknown>, next = f(readClip(p))
      p.pictures = next.pictures
      if (next.prompt_text) p.prompt_text = next.prompt_text; else delete p.prompt_text
    }, path)
  }
  const add = (more: RefPicture[]) => void change((c) => addPictures(c, more, max))
  const have = clip.pictures.map((p) => p.asset_id)
  const { ref, over } = useDropTarget((p) => onlyAssets(p) && refDrop(have, p, max).verdict.ok, (p) => add(refDrop(have, p, max).take.map((asset_id) => ({ asset_id, name: '' }))), (p) => refDrop(have, p, max).verdict)
  const full = clip.pictures.length >= max
  const fromWorld = (): MenuItem[] => {
    const all = worldPictures(profiles.length ? profiles : profilesForMentions())
    if (!all.length) return [{ label: 'Nobody and nothing in World has a picture yet', run: () => undefined, disabled: true }]
    return CLASSES.flatMap(([cls, title]) => { const mine = all.filter((x) => x.cls === cls)
      return mine.length ? [{ heading: title }, ...mine.map((x): MenuItem => ({ label: x.label, disabled: full || have.includes(x.asset_id), run: () => add([{ asset_id: x.asset_id, name: x.name }]) }))] : [] })
  }
  const commit = (p: RefPicture, i: number) => {
    if (!(p.asset_id in names)) return
    const name = names[p.asset_id]
    void (name.trim() === p.name ? Promise.resolve(true) : change((c) => namePicture(c, c.pictures[i]?.asset_id === p.asset_id ? i : c.pictures.findIndex((x) => x.asset_id === p.asset_id), name)))
      .then(() => setNames((x) => { const y = { ...x }; if (y[p.asset_id] === name) delete y[p.asset_id]; return y }))
  }
  // the caret in the words, read before the button takes the focus from them; else the end
  const readCaret = () => { const el = document.activeElement; caret.current = el instanceof HTMLTextAreaElement && el.dataset.prop === 'prompt_text' ? el.selectionStart : null }
  const verbs = (i: number) => [
    { label: `Put ${tagOf(i + 1)} in the words`, icon: Quote, off: false, run: () => { const at = caret.current; void change((c) => ({ ...c, prompt_text: putTag(c.prompt_text, i + 1, at) })) } },
    { label: 'Move up', icon: ArrowUp, off: i === 0, run: () => void change((c) => movePicture(c, i, -1)) },
    { label: 'Move down', icon: ArrowDown, off: i === clip.pictures.length - 1, run: () => void change((c) => movePicture(c, i, 1)) },
    { label: 'Take it out', icon: X, off: false, run: () => void change((c) => removePicture(c, i)) },
  ]
  return <>
    <label data-prop-label={d.key}>{d.label} <small>{clip.pictures.length} of {max}</small> <Help text={d.help ?? ''} /></label>
    <div ref={ref} className={`d-refs${over ? ' drop-over' : ''}`} data-prop={d.key} data-testid="clip-references">
      {clip.pictures.map((p, i) => <div key={p.asset_id} className="d-ref" data-ref={i + 1} data-called={calls(clip.prompt_text, i + 1)} onContextMenu={(e) => { caret.current = null; showMenu(e, verbs(i).map((v) => ({ label: v.label, icon: v.icon, disabled: v.off, run: v.run }))) }}>
        <img src={api.thumbUrl(p.asset_id, 256)} alt={`picture ${i + 1}`} draggable={false} />
        <div className="d-ref-what">
          <span className="d-ref-top"><b>{i + 1}</b>
            {verbs(i).map((v) => <button key={v.label} type="button" className={`d-ref-btn${v.icon === Quote && calls(clip.prompt_text, i + 1) ? ' called' : ''}`} title={v.icon === Quote && calls(clip.prompt_text, i + 1) ? `The words call ${tagOf(i + 1)} — put it in once more` : v.label} aria-label={`${v.label} — picture ${i + 1}`} disabled={v.off} onPointerDown={readCaret} onClick={v.run}><v.icon size={13} /></button>)}</span>
          <input aria-label={`what picture ${i + 1} shows`} title="Who or what it shows: told to the model before the words, unless they call the picture themselves" placeholder="who or what it shows" maxLength={160}
            value={names[p.asset_id] ?? p.name} onChange={(e) => setNames((x) => ({ ...x, [p.asset_id]: e.target.value }))} onBlur={() => commit(p, i)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
        </div>
      </div>)}
      {!clip.pictures.length && <div className="d-ref-none">Drop pictures here</div>}
      <span className="d-ref-add">
        <button type="button" className="cmd-btn" disabled={full} title={full ? `it reads ${max} pictures at most` : "a picture picked in the Bin below"} onClick={() => askPicture('A picture the clip is made from', (id) => add([{ asset_id: id, name: '' }]), 'the clip shows what it shows')}><FolderOpen size={16} /><span>From the Bin…</span></button>
        <MenuButton label={say('From World', 'From the cast')} icon={Globe} items={fromWorld} text />
      </span>
    </div>
  </>
}
