// proto05 wave 2, step 2g (D295): the look of the next picture — its tile in the making bar, after the basis pictures, and the form a click on it
// opens: which look, and which of its parts go (words, pictures, LoRA files). Also the look a keyframe has, in the keyframe's own panel.
import { X } from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../api/client'
import { CommandButton } from '../frame/CommandButton'
import { Help } from '../frame/Help'
import { useSession } from '../store/session'
import { panelModelOf, useGenerate, type LookPart } from '../suites/generate/generateStore'
import { LookSection as Fields } from '../suites/generate/GenerateColumn'
import { useBoard, type Keyframe } from './boardStore'
import { giveLook, leavePart, lookOf, madeWith, nextLook, NONE, ofKeyframe, openLook, setGraded, takeLook, useLooks, usualLook, type Look } from './looks'
import { Head } from './RedoForm'
import { useStudio } from './studioStore'

/** The next picture's look, as the bar has it now. */
function useNext(): { l: Look | null; view: ReturnType<typeof useLooks.getState>['view'] } {
  const view = useLooks((s) => s.view), p = useGenerate((g) => g.panel)
  useStudio((s) => `${s.view}/${s.opened?.keyframe}`); useBoard((s) => s.view)
  return { l: nextLook(p, view), view }
}

/** The bar's tile: the look the next picture gets, after the basis pictures; with none, that it gets none. */
export function LookTile() {
  const { l, view } = useNext(), rev = useLooks((s) => s.rev), left = useGenerate((g) => g.panel.style_without), pic = l?.pictures.find((p) => p.state === 'here')?.asset_id
  useEffect(() => { if (rev) void useGenerate.getState().refreshPreview() }, [rev, l?.id])                 // another look, or this one changed: what goes, and the time, are asked again
  if (!view?.looks.length) return null
  return <span className={`st-ref look${l ? left?.length ? ' partly' : '' : ' none'}`} title={l ? `the look: ${l.name}${left?.length ? ` · without its ${left.map((x) => PART[x]).join(' and its ')}` : ''}` : 'no look for this picture'}>
    <button type="button" className="st-clay-open" aria-label="the look of the picture" onClick={openLook}>{pic && !left?.includes('pictures') ? <img src={api.thumbUrl(pic, 256)} alt="" /> : <i>{l ? l.name : 'no look'}</i>}{pic && !left?.includes('pictures') && <small>{l!.name}</small>}</button>
    {l && <button type="button" aria-label="leave the look out" title="Make it without the look" onClick={() => takeLook(null)}><X size={11} /></button>}</span>
}

const PART: Record<LookPart, string> = { words: 'words', pictures: 'pictures', loras: 'LoRA files' }
function Part({ part, has, none = 'none in it', children }: { part: LookPart; has: boolean; none?: string; children: React.ReactNode }) {
  const out = useGenerate((g) => !!g.panel.style_without?.includes(part)), label = PART[part]
  return <div className={`st-look-part${out || !has ? ' out' : ''}`} data-part={part}><label className="chk"><input type="checkbox" checked={!out && has} disabled={!has} onChange={(e) => leavePart(part, !e.target.checked)} /> its {label}{has ? '' : `: ${none}`}</label>{has && children}</div>
}
/** Which look, and what of it goes. */
export function LookParts() {
  const { l, view } = useNext(), p = useGenerate((g) => g.panel), pv = useGenerate((g) => g.preview), caps = useSession((s) => s.capabilities), usual = usualLook(view)
  if (!view) return null
  if (!view.looks.length) return <><p className="st-facts">There is no look yet: words, pictures, LoRA files and a grade that every picture shares. loom2 comes with none.</p><div className="st-row"><CommandButton id="studio.look.new" text /></div></>
  const said = l && pv?.look?.name === l.name ? pv.look : null, here = l?.pictures.filter((x) => x.state === 'here') ?? [], model = caps?.models[panelModelOf(p, caps)], out = new Set(said?.no_room), given = new Set(said?.given)
  const name = (id: string) => id.split(/[\\/:]/).pop()?.replace(/\.safetensors$/, '') ?? id
  return <>
    <label htmlFor="st-look-which">Which look</label>
    <select id="st-look-which" value={p.style_id === null ? NONE : p.style_id && lookOf(p.style_id) ? p.style_id : ''} onChange={(e) => takeLook(e.target.value === NONE ? null : e.target.value || undefined)}>
      <option value="">{usual ? `the usual one · ${usual.name}` : 'the usual one: none yet'}</option><option value={NONE}>none</option>
      {view.looks.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
    {l && <>
      <Part part="words" has={!!l.words.trim()}><p className="st-words">{l.words}</p></Part>
      <Part part="pictures" has={l.shown && here.length > 0} none={here.length ? 'not shown to the models' : undefined}>
        <div className="st-with">{here.map((x) => { const state = p.style_without?.includes('pictures') ? 'out' : given.has(x.asset_id) ? 'there' : out.has(x.asset_id) ? 'room' : 'goes'
          return <span key={x.asset_id} className={`st-with-one ${state}`} data-id={x.asset_id} title={state === 'room' ? said?.why ?? `no room: ${model?.label.replace(/ · JSON$/, '') ?? 'this model'} takes ${model?.max_refs ?? 0}` : state === 'there' ? 'it is a basis picture of the bar already' : undefined}><img src={api.thumbUrl(x.asset_id, 256)} alt="" /></span> })}</div>
        {said?.why ? <p className="st-facts" role="alert">{said.why}.</p> : out.size > 0 && <p className="st-facts">No room for {out.size === 1 ? 'one of them' : `${out.size} of them`}: the model takes {model?.max_refs} pictures in all.</p>}</Part>
      <Part part="loras" has={l.loras.length > 0}><ul className="st-look-files">{l.loras.map((x) => { const why = said?.loras_out?.find((y) => y.model_id === x.model_id)?.why
        return <li key={x.model_id}>{name(x.model_id)} · {(x.strength ?? 1).toFixed(2)}{why ? <small>left out: {why}</small> : null}</li> })}</ul></Part>
      {said?.told && <details className="st-as-sent" open><summary>What the model is told about the pictures</summary><p className="st-words">{said.told}</p></details>}
      <div className="st-row"><CommandButton id="studio.look.show" text /></div></>}
  </>
}
export function LookForm({ close }: { close: () => void }) {
  return <div className="st-redo" data-testid="look-form"><Head title="The look of the picture" close={close} /><LookParts /></div>
}
/** … the same among the settings of the making, with the fields of words given one by one. */
export const LookFold = () => <Fields picker={<div className="st-redo"><LookParts /></div>} />

/** In a keyframe's panel: the look it has, what its picture was made with, and the grade over it. */
export function KeyframeLookPart({ k, open }: { k: Keyframe; open: boolean }) {
  const view = useLooks((s) => s.view)
  if (!view?.looks.length) return null
  const l = ofKeyframe(k, view), board = lookOf(view.board), says = madeWith(view.keyframes.find((x) => x.keyframe === k.id) ?? null, l), own = k.look === NONE || (k.look !== view.board && lookOf(k.look)) ? k.look! : ''
  return <>
    <label htmlFor="st-look">Look <Help text="The board’s, unless this keyframe should have another, or none. A picture already made stays as it is until it is made again." /></label>
    <select id="st-look" value={own} onChange={(e) => giveLook([k.id], e.target.value || null)}><option value="">{board ? `the board’s · ${board.name}` : 'the board’s: none yet'}</option><option value={NONE}>none</option>
      {view.looks.filter((x) => x.id !== view.board).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
    {says && <p className="st-facts">Its picture was {says}.</p>}
    {l?.grade_key && <label className="chk"><input type="checkbox" checked={!k.graded.includes(k.picture)} onChange={(e) => setGraded(k, !e.target.checked)} /> the grade lies over this picture</label>}
    <div className="st-row"><CommandButton id="studio.look.redo" text />{open && l?.grade_key ? <CommandButton id="studio.grade.into" text /> : null}</div>
  </>
}
