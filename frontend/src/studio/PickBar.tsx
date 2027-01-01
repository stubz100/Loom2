// proto05 wave 2, step 2c (D295): the bar at the picture's foot while something in it is picked — who it is, into the cast, change it, take
// it out, onto its own layer; the form of *Add to the cast*, which opens at the right; and the options of *Pick a thing* above the picture.
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, RefreshCw, UserCheck, X } from 'lucide-react'
import { CommandButton, MenuButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { Help } from '../frame/Help'
import { useSession } from '../store/session'
import { segmentTool } from '../store/modelCaps'
import { useAiPanel } from '../suites/edit/aiPanelStore'
import { EditParts } from '../suites/edit/EditSuite'
import { useEditor } from '../suites/edit/editorStore'
import { api } from '../api/client'
import { inOrder, SHOWS, showsKey, useCast, versionOf, type Kind } from './castStore'
import { addToCast, CUT, look, makeThisItems, thisIsItems, usePick, type CutTo } from './pick'

const ed = () => useEditor.getState()

export function AddForm() {
  const view = useCast((s) => s.view), cut = usePick()
  const all = inOrder(view?.members ?? [])
  const [kind, setKind] = useState<CutTo['kind']>('new'), [cls, setCls] = useState<Kind>('character'), [name, setName] = useState(''), [who, setWho] = useState(''), [label, setLabel] = useState('')
  const [version, setVersion] = useState(''), [shows, setShows] = useState(''), [keep, setKeep] = useState<string[]>([]), [busy, setBusy] = useState(false)
  const m = all.find((x) => x.id === who) ?? all[0], v = versionOf(m, kind === 'member' && version ? version : null)
  const why = kind === 'new' ? (name.trim() ? null : 'give it a name') : !m ? 'nobody is in the cast yet' : kind === 'version' ? (label.trim() ? null : 'say which version') : v?.final ? 'the look of this version is fixed' : null
  const changed = (Object.keys(CUT) as (keyof typeof CUT)[]).some((k) => cut[k] !== CUT[k])
  const go = async () => {
    if (why || busy) return
    setBusy(true)
    await addToCast(kind === 'new' ? { kind, name: name.trim(), cls } : kind === 'version' ? { kind, member: m!.id, label: label.trim(), keep } : { kind, member: m!.id, version: v!.id }, showsKey(shows).trim())
    setBusy(false)
  }
  return (
    <form className="st-add-form tool-opts" data-testid="add-to-cast" onSubmit={(e) => { e.preventDefault(); void go() }}>
      <div className="segmented full">{([['new', 'new'], ['version', 'new version'], ['member', 'one more picture']] as const).map(([k, l]) => <button key={k} type="button" className={kind === k ? 'active' : ''} aria-pressed={kind === k} disabled={k !== 'new' && !all.length} onClick={() => setKind(k)}>{l}</button>)}</div>
      {kind === 'new' ? <>
        <label htmlFor="st-add-name">name</label><input id="st-add-name" type="text" autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        <label>it is a</label><div className="segmented">{(['character', 'prop', 'place'] as const).map((c) => <button key={c} type="button" className={cls === c ? 'active' : ''} aria-pressed={cls === c} onClick={() => setCls(c)}>{c}</button>)}</div>
      </> : <>
        <label htmlFor="st-add-who">of</label><select id="st-add-who" value={m?.id ?? ''} onChange={(e) => { setWho(e.target.value); setVersion(''); setKeep([]) }}>{all.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        {kind === 'version' && <><label htmlFor="st-add-label">version</label><input id="st-add-label" type="text" autoFocus value={label} maxLength={40} placeholder="raincoat, older, at night …" onChange={(e) => setLabel(e.target.value)} />
          {!!v?.basis.length && <><label>stays true</label><div className="st-its" aria-label="basis pictures that stay">{v.basis.filter((b) => b.state === 'here').map((b) => <button key={b.asset_id} type="button" className={keep.includes(b.asset_id) ? 'active' : ''} aria-pressed={keep.includes(b.asset_id)} title="This one goes along into the new version"
            onClick={() => setKeep(keep.includes(b.asset_id) ? keep.filter((x) => x !== b.asset_id) : [...keep, b.asset_id])}><img src={api.thumbUrl(b.asset_id, 256)} alt="" /></button>)}</div></>}</>}
        {kind === 'member' && (m?.versions.length ?? 0) > 1 && <><label htmlFor="st-add-version">version</label><select id="st-add-version" value={v?.id ?? ''} onChange={(e) => setVersion(e.target.value)}>{m!.versions.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></>}
      </>}
      <label htmlFor="st-add-shows">it shows</label><input id="st-add-shows" type="text" list="st-add-list" value={shows} maxLength={120} placeholder="the face, from the front …" onChange={(e) => setShows(e.target.value)} />
      <datalist id="st-add-list">{SHOWS.map(([k, w]) => <option key={k} value={w} />)}</datalist>
      <label>picture</label><div className="segmented"><button type="button" className={cut.surroundings ? '' : 'active'} onClick={() => usePick.setState({ surroundings: false })}>cut out</button><button type="button" className={cut.surroundings ? 'active' : ''} onClick={() => usePick.setState({ surroundings: true })}>with what is around it</button></div>
      {!cut.surroundings && <><label>ground</label><div className="mask-row"><span className="sw" style={{ background: cut.ground ?? 'none' }}><input type="color" aria-label="the ground’s colour" value={cut.ground ?? CUT.ground!} onChange={(e) => usePick.setState({ ground: e.target.value })} /></span>
        <label className="chk"><input type="checkbox" checked={cut.ground === null} onChange={(e) => usePick.setState({ ground: e.target.checked ? null : CUT.ground })} /> none, see-through</label></div></>}
      <label htmlFor="st-add-margin">margin</label><span><input id="st-add-margin" type="number" min={0} max={200} value={cut.margin} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 0 && n <= 200) usePick.setState({ margin: n }) }} /> % of its longer side</span>
      <div className="full mask-row"><button type="submit" className="primary" disabled={!!why || busy} title={why ?? 'Cut it out, into the cast'}>Add</button><button type="button" className="quiet" onClick={() => usePick.setState({ form: false })}>Close</button>
        <button type="button" className="quiet" disabled={!changed} onClick={() => usePick.setState(CUT)} title="cut out, on grey, 6 % margin">defaults</button>{why && <span className="st-facts">{why}</span>}</div>
    </form>
  )
}

export function PickBar() {
  const open = useEditor((s) => !!s.doc && !!s.selection && !s.quickMask && !s.editingMask && !s.transform && !s.lassoPoly && !s.candidates && s.tool !== 'crop')
  const form = usePick((s) => s.form), looking = usePick((s) => s.looking), waits = useSession((s) => (looking ? s.jobs[looking]?.status === 'queued' : false))
  if (!open && !looking) return null
  return (
    <div className="mask-bar" data-testid="pick-bar" role="toolbar" aria-label="what is picked" onPointerDown={(e) => e.stopPropagation()}>
      <div className="mask-main">
        {looking ? <span className="mask-says">{waits ? 'Waiting for its turn to look …' : 'Looking for the outline …'}</span> : <b>Picked</b>}
        {open && <><MenuButton label="This is" icon={UserCheck} text items={thisIsItems} />
          <CommandButton id="studio.pick.add" text active={form} /><MenuButton label="Make this one" icon={RefreshCw} text items={makeThisItems} /><CommandButton id="studio.pick.change" text /><CommandButton id="studio.pick.out" text /><CommandButton id="edit.layer.viaCopy" text label="Onto its own layer" />
          <button className="quiet" title="Let go of it (Ctrl+D)" aria-label="let go of it" onClick={() => runCommand('edit.sel.none')}><X size={13} /></button></>}
      </div>
    </div>
  )
}

/** Above the picture while *Pick a thing* is in hand: what a click does, the words to look for, and every setting behind the fold. */
export function PickOptions() {
  const atOnce = usePick((s) => s.atOnce), away = useEditor((s) => s.latched.alt), points = useEditor((s) => s.aiPrompt.points.length + (s.aiPrompt.box ? 1 : 0))
  const words = useAiPanel((s) => s.selText), most = useAiPanel((s) => s.selMost), caps = useSession((s) => s.capabilities), byWords = segmentTool('text', caps)
  const [fold, setFold] = useState(false)
  useEffect(() => () => { if (ed().latched.alt) runCommand('edit.latch.alt') }, [])                       // it goes with the tool
  const say = (t: string) => useAiPanel.getState().set({ selText: t, ...(byWords ? { selModel: byWords, selMode: 'text' as const } : {}) })
  return (
    <div className="st-pick" data-testid="pick-options">
      <span className="segmented" role="group" aria-label="the next click"><button className={away ? '' : 'active'} aria-pressed={!away} onClick={() => { if (away) runCommand('edit.latch.alt') }} title="a click takes what is there; another adds to it">click takes it</button>
        <button className={away ? 'active' : ''} aria-pressed={away} onClick={() => { if (!away) runCommand('edit.latch.alt') }} title="a click leaves that part out (Alt)">click leaves it out</button></span>
      <label className="chk" title="off: click first, then look"><input type="checkbox" checked={atOnce} onChange={(e) => usePick.setState({ atOnce: e.target.checked })} /> at every click</label>
      {byWords && <input type="text" className="st-pick-words" aria-label="what to look for" value={words} placeholder="or in words: the red pump" onChange={(e) => say(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && words.trim()) { e.preventDefault(); say(words); void look() } }} />}
      {byWords && words.trim() && <label className="st-pick-most" title="How many of what the words say are picked: 1 is the likeliest one alone">at most <input type="number" min={1} max={50} value={most ?? 1} aria-label="how many at most" onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 50) useAiPanel.getState().set({ selMost: n === 1 ? null : n }) }} /></label>}
      <CommandButton id="studio.pick.look" text />
      {points > 0 && <button className="quiet" onClick={() => ed().setAiPrompt({ points: [], box: null })} title="the next click picks another thing">another thing</button>}
      <button className="quiet" aria-expanded={fold} data-testid="pick-settings" onClick={() => setFold(!fold)} title="every setting of the looking">settings {fold ? <ChevronUp size={12} /> : <ChevronDown size={12} />}</button>
      <Help text="Click a thing in the picture and its outline is found. A click on a jumper may find the jumper only: click the rest as well, or drag a box around the whole person. In words the likeliest one is found; at most says how many. A comma separates several things, and person:3 says it for one of them. The lasso, the brush and the quick mask lead to the same bar below the picture." />
      {fold && <div className="st-pick-fold" data-testid="pick-fold"><EditParts.SelectControls compact settings /></div>}
    </div>
  )
}
