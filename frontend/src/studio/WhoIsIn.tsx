// proto05 wave 2 (D295): who is in a picture, and in which version — of a keyframe also the version it should show, when that is another
// one. In the open picture somebody's outline can be taken as the selection again. And the Cast beside the layers: everyone, their basis
// pictures to drag from, and *This is …* for what is picked.
import { Plus, SquareDashed, UserCheck, X } from 'lucide-react'
import { api } from '../api/client'
import { CommandButton, MenuButton } from '../frame/CommandButton'
import { beginDrag } from '../frame/drag'
import { openPicture } from './actions'
import { keyframeOf, useBoard, type Keyframe } from './boardStore'
import { memberPicture, startWith, whoItems } from './castActions'
import { inOrder, olderShort, olderWhy, showsWords, useCast, versionOf, whoIn, type Member } from './castStore'
import { enterKind } from './kinds'
import { noCast, selectThem, thisIs, usePick } from './pick'
import { AddForm } from './PickBar'
import { RedoForm } from './RedoForm'
import { show, useStudio } from './studioStore'
import { useEditor } from '../suites/edit/editorStore'

export function WhoIsIn({ picture, k }: { picture: string; k: Keyframe | null }) {
  const view = useCast((s) => s.view), inPicture = useStudio((s) => s.view === 'picture')
  useCast((s) => s.open)
  const who = view ? whoIn(picture, k?.id ?? null).filter((w) => view.members.some((x) => x.id === w.member)) : []
  return (
    <><label>Who is in it</label><div className="st-who" data-testid="who-is-in">
      {who.map((w) => { const m = view!.members.find((x) => x.id === w.member)!, pic = memberPicture(m)
        const other = (id: string) => { if (!k) { void useCast.getState().itIs(picture, w.id, id); return }
          const cast = { ...k.cast }; if (id === w.version) delete cast[m.id]; else cast[m.id] = id; void useBoard.getState().change(k.id, { cast }, true) }
        return <div key={w.id} className={w.older.length ? 'older' : ''} data-id={m.id}>
          <button className="quiet" title={`Show ${m.name} in the Cast`} onClick={() => { useCast.getState().show(m.id); show('cast') }}>{pic && <img src={pic} alt="" />}{m.name}</button>
          {m.versions.length > 1 && <select aria-label={k ? `${m.name}: the version it should show` : `${m.name}: the version it shows`} value={k?.cast[m.id] ?? w.version} onChange={(e) => other(e.target.value)}>{m.versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select>}
          {inPicture && (w.box ? <button className="quiet" title="Take their outline as the selection" aria-label={`select ${m.name}`} onClick={() => void selectThem(picture, w.id)}><SquareDashed size={12} /></button>
            : <small title="Pick them in the picture, then: This is">no outline yet</small>)}
          <button className="quiet" title="Not in this picture" aria-label={`${m.name} is not in it`} onClick={() => void useCast.getState().notThere(picture, w.id)}><X size={12} /></button>
          {w.older.length > 0 && <small className="why" title={olderWhy(w)}>{olderShort(m, w, k?.cast[m.id])}</small>}</div> })}
      <MenuButton label="who" icon={Plus} size={12} text items={() => whoItems(picture, k?.id ?? null)} /></div></>
  )
}

function Row({ m, picked }: { m: Member; picked: boolean }) {
  const v = versionOf(m), basis = v?.basis.filter((b) => b.state === 'here') ?? []
  return (
    <div className="st-cast-row" data-id={m.id}>
      <div className="st-row"><b>{m.name}</b>{m.versions.length > 1 && <span className="st-facts">{v?.label}</span>}<span className="spacer" />
        {picked ? <button className="quiet" onClick={() => void thisIs(m)} title={`What is picked is ${m.name}`}><UserCheck size={12} /> This is {m.name}</button> : <button className="quiet" onClick={() => { enterKind('picture'); startWith(m) }} title={`${m.name}’s name into the words of a new picture`}>into the words</button>}</div>
      <div className="st-its">{basis.map((b) => <button key={b.asset_id} title={`${showsWords(b.shows) || 'A basis picture'}. Drag it into the picture or into the bar below, or click to open it.`} onPointerDown={(e) => beginDrag(e, () => ({ items: [{ kind: 'asset', id: b.asset_id, media: 'image' }], from: 'cast', thumb: api.thumbUrl(b.asset_id, 256) }))} onClick={() => void openPicture(b.asset_id, null, { member: m.id, version: v!.id })}><img src={api.thumbUrl(b.asset_id, 256)} alt={showsWords(b.shows)} draggable={false} /></button>)}</div>
    </div>
  )
}
export function CastTab() {
  const opened = useStudio((s) => s.opened), view = useCast((s) => s.view)
  useBoard((s) => s.view); useEditor((s) => `${!!s.selection}${s.quickMask}${s.editingMask}${!!s.transform}`)
  const all = inOrder(view?.members ?? []), picked = noCast() === null, form = usePick((s) => s.form), again = usePick((s) => s.again)
  return (
    <div className="st-panel" data-testid="cast-tab">
      {again && <RedoForm />}
      {form && picked && <><h3>Add to the cast</h3><AddForm /></>}
      {opened && <WhoIsIn picture={opened.picture} k={keyframeOf(opened.keyframe)} />}
      <label>The cast</label>
      {!all.length && <p className="st-facts">Nobody yet. Pick somebody in the picture, then Add to the cast.</p>}
      {all.map((m) => <Row key={m.id} m={m} picked={picked} />)}
      <div className="st-col"><CommandButton id="studio.cast" text label="Open the Cast" /></div>
    </div>
  )
}
