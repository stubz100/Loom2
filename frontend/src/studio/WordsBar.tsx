// proto05 wave 2, 2d (D295): the words of the making bar with the list of who can be named, and under them who comes along with their
// basis pictures (names.ts).
import { ChevronDown } from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../api/client'
import { runCommand, sep, type MenuItem } from '../frame/commands'
import { openPressMenu } from '../frame/ContextMenu'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { useCast, versionOf } from './castStore'
import { along, follow, followWords, hush, inVersion, leaveOut, matching, stateWords, take, takes, useNames, type Along as Who } from './names'
import { show } from './studioStore'

export function Words() {
  const text = useGenerate((g) => g.panel.text), refs = useGenerate((g) => g.panel.refs.length), { at, q, i } = useNames()
  const view = useCast((s) => s.view), list = at === null ? [] : matching(q, view?.members ?? [])
  const mode = useGenerate((g) => g.panel.prompt_mode), mentions = useGenerate((g) => g.panel.mentions)
  useEffect(followWords, [text, mode, view, mentions])
  useEffect(() => hush, [])
  const seen = (e: { currentTarget: HTMLTextAreaElement }) => follow(e.currentTarget.value, e.currentTarget.selectionStart, false)
  return (
    <div className="st-words">
      {list.length > 0 && <div className="st-names" role="listbox" id="st-names" aria-label="the cast">{list.map((m, n) => { const b = versionOf(m)?.basis.find((x) => x.state === 'here')
        return <button key={m.id} type="button" role="option" id={`st-name-${n}`} aria-selected={n === i} className={n === i ? 'active' : ''} onPointerDown={(e) => { e.preventDefault(); if (e.button === 0) take(m) }} onPointerMove={() => { if (n !== i) useNames.setState({ i: n }) }}>
          {b ? <img src={api.thumbUrl(b.asset_id, 256)} alt="" /> : <span className="none" />}{m.name}<small>{m.cls}</small></button> })}</div>}
      <textarea id="st-words" rows={2} value={text} aria-label="words" aria-autocomplete="list" aria-controls={list.length ? 'st-names' : undefined} aria-activedescendant={list.length ? `st-name-${i}` : undefined}
        placeholder={refs ? 'What should be different?' : 'What do you see? @ names somebody of the cast'}
        onChange={(e) => { useGenerate.getState().set({ text: e.target.value }); follow(e.target.value, e.target.selectionStart, true) }} onClick={seen} onKeyUp={(e) => { if (/^(Arrow(Left|Right)|Home|End)$/.test(e.key)) seen(e) }} onBlur={hush}
        onKeyDown={(e) => {
          if (list.length) {
            const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
            if (step) { e.preventDefault(); useNames.setState({ i: (i + step + list.length) % list.length }); return }
            if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === 'Tab') { e.preventDefault(); take(list[Math.min(i, list.length - 1)]); return }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hush(); return }
          }
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); hush(); runCommand('studio.make') }
        }} />
    </div>
  )
}

const menuOf = (w: Who): MenuItem[] => [
  ...(w.m.versions.length > 1 ? [{ heading: 'In this picture they are' } as MenuItem, ...w.m.versions.map((v) => ({ label: v.label, checked: v.id === w.v.id, run: () => inVersion(w.m.id, v.id) })), sep] : []),
  { label: 'Take all their pictures along', disabled: !w.ref.without?.length, run: () => { for (const id of w.ref.without ?? []) leaveOut(w.m.id, id, false) } },
  { label: 'Only the name, without them', run: () => useGenerate.getState().removeMention(w.ref.group_id) },
  sep, { label: 'Show in the Cast', run: () => { useCast.getState().show(w.m.id, w.v.id); show('cast') } }]

/** Who comes along: each with the version meant and the basis pictures; a click leaves one out, another takes it along again. */
export function AlongRow() {
  const p = useGenerate((g) => g.panel), pv = useGenerate((g) => g.preview), all = useCast((s) => s.view?.members), caps = useSession((s) => s.capabilities)
  const who = along(p, pv, all ?? [])
  if (!who.length || !caps) return null
  const { model, max } = takes(p), full = who.some((w) => w.pictures.some((x) => x.state === 'room'))
  return (
    <div className="st-along" data-testid="along" aria-label="who comes along">
      {who.map((w) => (
        <div key={w.m.id} className="st-with" data-member={w.m.name}>
          <button type="button" className="quiet" aria-haspopup="menu" title={`${w.m.name} — the version, and what comes along`} onPointerDown={(e) => openPressMenu(e, () => menuOf(w))}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openPressMenu({ button: 0, currentTarget: e.currentTarget, preventDefault: () => e.preventDefault() }, () => menuOf(w), true) }}>
            <b>{w.m.name}</b>{w.m.versions.length > 1 ? <span> · {w.v.label}</span> : null}<ChevronDown size={11} /></button>
          {w.pictures.map((x) => <button key={x.id} type="button" className={`st-with-one ${x.state}`} data-id={x.id} aria-pressed={x.state === 'goes'} disabled={x.state === 'there'} aria-label={`${w.m.name}${x.shows ? `, ${x.shows}` : ''}`}
            title={`${x.shows ? `${x.shows} · ` : ''}${stateWords(x.state, model, max)}`} onClick={() => leaveOut(w.m.id, x.id, x.state !== 'out')}><img src={api.thumbUrl(x.id, 256)} alt="" /></button>)}
          {!w.pictures.length && <small>no basis picture yet: the words only</small>}
        </div>))}
      {full && <small className="st-full">{max ? `${model} takes ${max}` : `${model} takes no basis pictures`}</small>}
    </div>
  )
}
