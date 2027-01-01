// proto05 wave 2, 2d (D295): the words of the making bar with the list of who can be named, and under them who comes along with their
// basis pictures (names.ts). 2e: the same for the words of *Change it…*.
import { ChevronDown, Sprout } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { api } from '../api/client'
import { runCommand, sep, type MenuItem } from '../frame/commands'
import { openPressMenu } from '../frame/ContextMenu'
import { askText, useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { useAiPanel } from '../suites/edit/aiPanelStore'
import { useCast, versionOf, wordsOf } from './castStore'
import { asItsPicture } from './actions'
import { allWords, along, bareName, calledAs, CHANGE, coloursAs, POINTED, saysCalled, changeTakes, follow, followWords, hush, inVersion, leaveOut, leaveOutOnly, leaveWords, MAKING, matching, shareOut, stateWords, take, takes, useChangeNames, useNames, type Along as Who, type Bar } from './names'
import { sideItems } from './sides'
import { show } from './studioStore'

/** The list stands over whatever holds the words, which may scroll and would cut it off: above them, or below where there is more room. */
function listAt(el: HTMLElement): CSSProperties {
  const r = el.getBoundingClientRect(), above = r.top - 12, below = window.innerHeight - r.bottom - 12
  return { left: r.left, ...(above >= Math.min(320, below) ? { bottom: window.innerHeight - r.top + 4, maxHeight: Math.min(320, above) } : { top: r.bottom + 4, maxHeight: Math.min(320, below) }) }
}
/** Words, and the list of who can be named in them. `run`: what Ctrl+Enter does. */
export function Named({ bar, text, rows, label, placeholder, run }: { bar: Bar; text: string; rows: number; label: string; placeholder: string; run: string }) {
  const { at, q, i, bar: whose } = useNames(), view = useCast((s) => s.view), list = at === null || whose !== bar.id ? [] : matching(q, view?.members ?? [])
  const box = useRef<HTMLTextAreaElement>(null), [where, setWhere] = useState<CSSProperties>({}), open = list.length > 0
  useEffect(() => hush, [])
  useLayoutEffect(() => { if (open && box.current) setWhere(listAt(box.current)) }, [open, text])
  const seen = (e: { currentTarget: HTMLTextAreaElement }) => follow(e.currentTarget.value, e.currentTarget.selectionStart, false, bar)
  return (
    <div className="st-words">
      {list.length > 0 && <div className="st-names" role="listbox" id="st-names" aria-label="the cast" style={where}>{list.map((m, n) => { const b = versionOf(m)?.basis.find((x) => x.state === 'here')
        return <button key={m.id} type="button" role="option" id={`st-name-${n}`} aria-selected={n === i} className={n === i ? 'active' : ''} onPointerDown={(e) => { e.preventDefault(); if (e.button === 0) take(m, bar) }} onPointerMove={() => { if (n !== i) useNames.setState({ i: n }) }}>
          {b ? <img src={api.thumbUrl(b.asset_id, 256)} alt="" /> : <span className="none" />}{m.name}<small>{m.cls}</small></button> })}</div>}
      <textarea ref={box} id={bar.id} rows={rows} value={text} aria-label={label} aria-autocomplete="list" aria-controls={list.length ? 'st-names' : undefined} aria-activedescendant={list.length ? `st-name-${i}` : undefined}
        placeholder={placeholder}
        onChange={(e) => { bar.write(e.target.value); follow(e.target.value, e.target.selectionStart, true, bar) }} onClick={seen} onKeyUp={(e) => { if (/^(Arrow(Left|Right)|Home|End)$/.test(e.key)) seen(e) }} onBlur={hush}
        onKeyDown={(e) => {
          if (list.length) {
            const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
            if (step) { e.preventDefault(); useNames.setState({ i: (i + step + list.length) % list.length }); return }
            if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === 'Tab') { e.preventDefault(); take(list[Math.min(i, list.length - 1)], bar); return }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hush(); return }
          }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); hush(); runCommand(run) }
        }} />
    </div>
  )
}

export function Words() {
  const text = useGenerate((g) => g.panel.text), refs = useGenerate((g) => g.panel.refs.length)
  return <Named bar={MAKING} text={text} rows={7} label="words" placeholder={refs ? 'What should be different?' : 'What do you see? @ names somebody of the cast'} run="studio.make" />
}
/** The band's basis follows the names in its words, wherever they stand. */
export function useFollowed(): void {
  const text = useGenerate((g) => allWords(g.panel)), view = useCast((s) => s.view), mentions = useGenerate((g) => g.panel.mentions)
  useEffect(() => followWords(), [text, view, mentions])
}
/** The words of *Change it…*, with who comes along under them. */
export function ChangeWords({ placeholder }: { placeholder: string }) {
  const text = useAiPanel((s) => s.prompt), refs = useAiPanel((s) => s.refs), mentions = useChangeNames((s) => s.mentions), view = useCast((s) => s.view), { model, max } = changeTakes()
  useAiPanel((s) => s.inpaintModel)
  useEffect(() => followWords(CHANGE), [text, view, mentions])
  return <div><Named bar={CHANGE} text={text} rows={3} label="what to paint there" placeholder={placeholder} run="edit.ai.inpaint" />
    <Along bar={CHANGE} who={shareOut(along({ refs, mentions }, null, view?.members ?? []), Math.max(0, max - refs.length))} model={model} max={max} /></div>
}

async function ownWords(w: Who, bar: Bar): Promise<void> {
  const words = await askText({ title: `What the model is told instead of ${w.m.name}`, text: '{pictures} becomes the number of the basis picture: image 3.', initial: w.ref.called ?? POINTED[w.m.cls], okLabel: 'Use it' })
  if (words?.trim()) calledAs(w.m.id, words.trim(), bar)
}
/** What the model is told for a name: some paint a name as lettering, on a sign or on the clothes (D302). */
const toldItems = (w: Who, bar: Bar): MenuItem[] => { const c = w.ref.called ?? null, own = !!c && c !== POINTED[w.m.cls]
  return [{ heading: 'Its name in the words becomes' }, { label: w.m.name, checked: !c, run: () => calledAs(w.m.id, null, bar) }, { label: saysCalled(POINTED[w.m.cls]), checked: c === POINTED[w.m.cls], run: () => calledAs(w.m.id, POINTED[w.m.cls], bar) },
    { label: own ? `“${saysCalled(c)}”…` : 'Words of your own…', checked: own, run: () => void ownWords(w, bar) },
    ...(w.v.colours.length ? [{ heading: 'Its colours' } as MenuItem, { label: 'As words: steel blue', checked: w.ref.colours === 'words', run: () => coloursAs(w.m.id, 'words', bar) }, { label: 'As codes: #2F7192', checked: w.ref.colours !== 'words', run: () => coloursAs(w.m.id, 'codes', bar) }] : [])] }
/** A place's picture that goes along: what the next one can be made as. */
const placePicture = (w: Who, bar: Bar): string | null => (w.m.cls === 'place' && bar === MAKING ? w.pictures.find((x) => x.state === 'goes' || x.state === 'there')?.id ?? null : null)
const menuOf = (w: Who, bar: Bar): MenuItem[] => [
  ...(w.m.versions.length > 1 ? [{ heading: 'In this picture they are' } as MenuItem, ...w.m.versions.map((v) => ({ label: v.label, checked: v.id === w.v.id, run: () => inVersion(w.m.id, v.id, bar) })), sep] : []),
  { label: 'Take all their pictures along', disabled: !w.ref.without?.length, run: () => leaveOutOnly(w.m.id, [], bar) },
  { label: 'Only those that show them', items: sideItems(w.v.basis, w.ref.without ?? [], (out) => leaveOutOnly(w.m.id, out, bar)) },
  { label: 'Only the name, without them', run: () => bareName(w.ref, bar) },
  ...(wordsOf(w.v) ? [{ label: 'The words about them', items: [{ label: 'Said with the name', checked: !w.ref.unsaid, run: () => leaveWords(w.m.id, false, bar) }, { label: 'Left out of this picture', checked: !!w.ref.unsaid, run: () => leaveWords(w.m.id, true, bar) }] } as MenuItem] : []),
  { label: 'What the model is told', items: toldItems(w, bar) },
  ...(placePicture(w, bar) ? [{ label: 'With its picture’s seed', run: () => void asItsPicture(w.m.name, placePicture(w, bar)!) } as MenuItem] : []),
  sep, { label: 'Show in the Cast', run: () => { useCast.getState().show(w.m.id, w.v.id); show('cast') } }]

export function AlongRow() {
  const p = useGenerate((g) => g.panel), pv = useGenerate((g) => g.preview), all = useCast((s) => s.view?.members)
  return <Along bar={MAKING} who={along(p, pv, all ?? [])} {...takes(p)} look={pv?.look?.pictures?.length ?? 0} />
}
/** Who comes along: each with the version meant and the basis pictures; a click leaves one out, another takes it along again. */
function Along({ bar, who, model, max, look = 0 }: { bar: Bar; who: Who[]; model: string; max: number; look?: number }) {
  const caps = useSession((s) => s.capabilities)
  if (!who.length || !caps) return null
  const full = who.some((w) => w.pictures.some((x) => x.state === 'room'))
  return (
    <div className="st-along" data-testid="along" aria-label="who comes along">
      {who.map((w) => (
        <div key={w.m.id} className="st-with" data-member={w.m.name}>
          <button type="button" className="quiet" aria-haspopup="menu" title={`${w.m.name} — the version, and what comes along`} onPointerDown={(e) => openPressMenu(e, () => menuOf(w, bar))}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openPressMenu({ button: 0, currentTarget: e.currentTarget, preventDefault: () => e.preventDefault() }, () => menuOf(w, bar), true) }}>
            <b>{w.m.name}</b>{w.m.versions.length > 1 ? <span> · {w.v.label}</span> : null}<ChevronDown size={11} /></button>
          {w.pictures.map((x) => <button key={x.id} type="button" className={`st-with-one ${x.state}`} data-id={x.id} aria-pressed={x.state === 'goes'} disabled={x.state === 'there'} aria-label={`${w.m.name}${x.shows ? `, ${x.shows}` : ''}`}
            title={`${x.shows ? `${x.shows} · ` : ''}${stateWords(x.state, model, max)}`} onClick={() => leaveOut(w.m.id, x.id, x.state !== 'out', bar)}><img src={api.thumbUrl(x.id, 256)} alt="" /></button>)}
          {wordsOf(w.v) && <button type="button" className={`quiet st-its-words${w.ref.unsaid ? ' out' : ''}`} aria-pressed={!w.ref.unsaid} title={w.ref.unsaid ? `Left out of this picture; click to say them again: ${w.v.words}` : `Said with the name: ${w.v.words}. Click to leave them out of this picture; the name and the pictures still go`} onClick={() => leaveWords(w.m.id, !w.ref.unsaid, bar)}>words</button>}
          {!w.pictures.length && <small>{w.ref.unsaid || !wordsOf(w.v) ? 'no basis picture yet: the name only' : 'no basis picture yet: the words only'}</small>}
          {(!!w.ref.called || w.m.cls === 'place') && w.pictures.some((x) => x.state === 'goes') && <button type="button" className="quiet st-told" title={w.ref.called ? 'What the model is told instead of the name; click to choose' : 'The model reads the name: it may paint it as a sign. Click to choose'} onPointerDown={(e) => openPressMenu(e, () => toldItems(w, bar))}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openPressMenu({ button: 0, currentTarget: e.currentTarget, preventDefault: () => e.preventDefault() }, () => toldItems(w, bar), true) }}>told as “{w.ref.called ? saysCalled(w.ref.called) : w.m.name}”</button>}
          {placePicture(w, bar) && <button type="button" className="quiet st-seed" title={`Made with the seed, the model and the shape of this picture, ${w.m.name} stays as it is there. One seed is one picture; other words give another. For another side of it, use its clay.`} onClick={() => void asItsPicture(w.m.name, placePicture(w, bar)!)}><Sprout size={12} /> with its picture’s seed</button>}
        </div>))}
      {full && <small className="st-full">{max ? `${model} takes ${max}${look ? `, ${look === 1 ? 'one' : look} of them for the look` : ''}` : `${model} takes no basis pictures`}</small>}
    </div>
  )
}
