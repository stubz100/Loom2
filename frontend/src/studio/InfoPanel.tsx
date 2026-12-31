// D303: *info* at the right — how the picture or the 3D model that was clicked last was made. A picture it was made from can be gone to from
// here, and back again; whichever is picked next is shown at once. The tabs stand here too, so that they are the same in every view.
import { ChevronLeft } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { CommandButton } from '../frame/CommandButton'
import { PictureInfo } from '../frame/PictureInfo'
import { Eye } from '../frame/PictureViewer'
import { useAsset } from '../frame/useAsset'
import { moreLikeThis, openPicture } from './actions'

export interface Thing { id: string; label: string }
/** The tabs over the right column. */
export function Tabs<T extends string>({ tabs, now, pick }: { tabs: [T, string][]; now: T; pick: (t: T) => void }) {
  return <div className="tabs2" role="tablist">{tabs.map(([t, label]) => <button key={t} type="button" role="tab" aria-selected={t === now} className={t === now ? 'active' : ''} onClick={() => pick(t)}>{label}</button>)}</div>
}

/** `things`: what there is to show, the first one first; `head` and `foot`: what the place itself says about it. */
export function InfoPanel({ things, none, head, foot }: { things: Thing[]; none: string; head?: ReactNode; foot?: ReactNode }) {
  const [on, setOn] = useState<string | null>(null), [way, setWay] = useState<string[]>([]), key = things.map((t) => t.id).join(), [was, setWas] = useState(key)
  if (was !== key) { setWas(key); setOn(null); setWay([]) }                                                    // another one was picked: that one, from its beginning
  const main = things.find((t) => t.id === on) ?? things[0], id = way.at(-1) ?? main?.id ?? null, [gone, setGone] = useState<string | null>(null), a = useAsset(id, () => setGone(id))
  if (!main || !id) return <div className="st-panel st-none">{none}</div>
  return (
    <div className="st-panel st-info" data-testid="info-panel">
      {things.length > 1 && <div className="segmented st-info-of" role="group" aria-label="which one">{things.map((t) => <button key={t.id} type="button" className={t.id === main.id ? 'active' : ''} aria-pressed={t.id === main.id} onClick={() => { setOn(t.id); setWay([]) }}>{t.label}</button>)}</div>}
      {way.length > 0 && <button type="button" className="quiet st-info-back" onClick={() => setWay(way.slice(0, -1))}><ChevronLeft size={13} /> {way.length > 1 ? 'the one before' : 'back to the one that is picked'}</button>}
      {(way.length > 0 || things.length > 1) && a && a.kind !== 'mesh' && <span className="st-info-picture has-eye"><img src={api.thumbUrl(id, 512)} alt="" draggable={false} /><Eye id={id} edit={(x) => void openPicture(x)} /></span>}
      {!way.length && head}
      {a ? <PictureInfo key={id} a={a} go={(x) => setWay([...way, x])} more={a.kind === 'image' ? () => void moreLikeThis(id) : null} /> : gone === id ? <p className="st-facts">It is gone: nothing is known about it any more.</p> : null}
      {!way.length && foot}
    </div>
  )
}
/** What can be done with a sketch, under what is known about it. */
export const SketchActions = () => <div className="st-col">{['studio.keep', 'studio.changeWords', 'studio.basis', 'studio.angle'].map((c) => <CommandButton key={c} id={c} text />)}</div>
