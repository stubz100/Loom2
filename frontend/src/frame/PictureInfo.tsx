// D303: how the picked picture was made — the same in the Info tab of every room and beside the large look. It is given the record and draws
// what info.ts read out of it; `go` shows another picture it was made from, `more` puts its fields back into the band.
import { Copy, CopyPlus } from 'lucide-react'
import { useMemo } from 'react'
import { api } from '../api/client'
import type { Asset } from '../api/types'
import { useSession } from '../store/session'
import { Help } from './Help'
import { asText, infoOf, type Row } from './info'
import './info.css'

const copy = (text: string, says: string) => void navigator.clipboard?.writeText(text).then(() => useSession.getState().toast(says, 'info'))
const Rows = ({ rows }: { rows: Row[] }) => <dl>{rows.map((r) => <div key={r.key} data-row={r.key}><dt>{r.label}{r.help && r.key !== 'file' && <Help text={r.help} />}</dt>
  <dd title={r.key === 'file' ? r.help : undefined}>{r.value}{r.copy && <button type="button" className="quiet" title={`Copy the ${r.label}`} aria-label={`copy the ${r.label}`} onClick={() => copy(r.copy!, `The ${r.label} is copied`)}><Copy size={12} /></button>}</dd></div>)}</dl>

export function PictureInfo({ a, go, more }: { a: Asset; go: (id: string, among: string[]) => void; more?: (() => void) | null }) {
  const caps = useSession((s) => s.capabilities), i = useMemo(() => infoOf(a, caps), [a, caps]), all = i.words.map((w) => (w.label ? `${w.label}: ${w.text}` : w.text)).join('\n')
  return (
    <div className="info" data-testid="picture-info" data-id={a.id}>
      <p className="info-way">{i.way}</p>
      <Rows rows={i.rows} />
      {i.words.length > 0 && <section aria-label="its words"><h4>its words <button type="button" className="quiet" title="Copy the words" aria-label="copy the words" onClick={() => copy(all, 'The words are copied')}><Copy size={12} /></button></h4>
        {i.words.map((w, n) => <p key={n}>{w.label && <small>{w.label}</small>}{w.text}</p>)}
        {i.sent && <details><summary>as the model got them</summary><p>{i.sent}</p></details>}</section>}
      {i.not && <section aria-label="what should not be in it"><h4>what should not be in it</h4><p>{i.not.text}</p>{!i.not.used && <p className="info-note">The model ran without this: it has no part for it at these settings.</p>}</section>}
      {i.from.length > 0 && <section aria-label="made from"><h4>made from</h4><div className="info-from">{i.from.map((x) => <button key={x.id} type="button" className={x.left ? 'left' : ''} data-id={x.id} title={x.left ?? 'How this one was made'} onClick={() => go(x.id, [a.id, ...i.from.map((y) => y.id)])}>
        <img src={api.thumbUrl(x.id, 256)} alt="" draggable={false} />{x.who && <span>{x.who}</span>}</button>)}</div></section>}
      {i.names.length > 0 && <section aria-label="the names in the words"><h4>the names in the words</h4><Rows rows={i.names} /></section>}
      {i.clay && <section aria-label="the clay behind it"><h4>the clay behind it</h4><p>{[i.clay.way, i.clay.who].filter(Boolean).join(': ')}</p></section>}
      {i.look && <section aria-label="its look"><h4>its look</h4><p>{i.look.name && <b>{i.look.name}</b>}{i.look.name && i.look.words ? <br /> : null}{i.look.words}</p>{i.look.left.length > 0 && <p className="info-note">left out: {i.look.left.join(', ')}</p>}</section>}
      {i.files.length > 0 && <section aria-label="LoRA files"><h4>LoRA files</h4><Rows rows={i.files} /></section>}
      {i.rest.length > 0 && <details className="info-rest"><summary>all other settings <small>· {i.rest.length}</small></summary><Rows rows={i.rest} /></details>}
      <div className="info-do">{more && <button type="button" title="Its words, model, settings and basis pictures in the band again" onClick={more}><CopyPlus size={14} /> More like this</button>}
        <button type="button" className="quiet" title="Everything here as text" onClick={() => copy(asText(i), 'All of it is copied')}><Copy size={13} /> Copy all</button></div>
    </div>
  )
}
