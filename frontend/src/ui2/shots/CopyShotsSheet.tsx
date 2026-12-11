// RS7d (D225, proto02 08 §7.21): the *Copy to other shots…* sheet — the Flow's shots to tick (the source greyed), the two ticks Draft and
// Post, Copy ▶; then the report per shot: what came, what is to redo, what was skipped and why. Opened by the `shots.copy` command from a
// shot's right-click on the shot rail (Clay, Post) and on Shots' storyboard.
import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Help } from '../../frame/Help'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { hasDraft, useCopyShots, type Copied } from './copyShots'
import { useRouteRows } from './scene'
import './copyShots.css'

const HELP = "The Draft copies this shot's Draft graph into each shot ticked, bound to that shot's scene and characters; the Post copies its grade, "
  + 'its effects, its layers by hand and the output settings, and its AI steps as steps still to run. Each shot keeps a snapshot of its own '
  + 'first; nothing runs on the GPU. What cannot come (a character the shot lacks, a pick in the picture) is listed to redo.'

function Report({ items }: { items: Copied[] }) {
  return (
    <ul className="cs-report" data-testid="copy-report">
      {items.map((x) => (
        <li key={x.shot_id} data-id={x.shot_id} data-state={x.skipped ? 'skipped' : 'copied'}>
          <b>{x.name}</b>
          {x.skipped ? <span className="cs-skipped"> — skipped: {x.skipped}</span> : (
            <>
              <span className="cs-copied"> — {x.copied.join(' · ')}{x.post_made ? ' (its Post made from its take)' : ''}</span>
              {x.listed.length ? <ul className="cs-redo" aria-label="to redo">{x.listed.map((t, i) => <li key={i}>{t}</li>)}</ul> : null}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

export function CopyShotsSheet() {
  const from = useCopyShots((s) => s.from)
  return from ? <Sheet /> : null
}

function Sheet() {
  const st = useCopyShots()
  const route = useRouteRows()
  const shots = useStory((s) => s.shots)
  const box = useRef<HTMLDivElement>(null)
  const isOpen = !!st.from
  useEffect(() => { if (isOpen) box.current?.focus() }, [isOpen])
  useEffect(() => {
    if (!isOpen) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSession.getState().ask) { e.preventDefault(); e.stopImmediatePropagation(); useCopyShots.getState().close() } }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [isOpen])
  if (!st.from) return null
  const onRoute = new Set(route.map((r) => r.shot.id))
  const rows = [...route.map((r) => ({ id: r.shot.id, label: `${r.n} · ${r.label}`, loose: false })),
    ...shots.filter((s) => !onRoute.has(s.id)).map((s) => ({ id: s.id, label: s.name, loose: true }))]
  const source = route.find((r) => r.shot.id === st.from)?.label ?? shots.find((s) => s.id === st.from)?.name ?? 'this shot'
  const others = rows.filter((r) => r.id !== st.from).map((r) => r.id)
  const draftOk = hasDraft(st.from)
  const ready = st.picks.length > 0 && (st.draft || st.post) && !st.busy
  return (
    <div className="modal-backdrop" onClick={() => st.close()}>
      <div ref={box} tabIndex={-1} className="modal copy-shots" role="dialog" aria-label="Copy to other shots" data-testid="copy-shots" onClick={(e) => e.stopPropagation()}>
        <div className="head">
          Copy {source} to other shots <Help text={HELP} />
          <span className="spacer" />
          <button className="quiet" onClick={() => st.close()} title="Close (Esc)" aria-label="Close" disabled={st.busy}><X size={16} /></button>
        </div>
        <div className="body">
          {st.report ? <Report items={st.report} /> : (
            <>
              <div className="cs-what" role="group" aria-label="What to copy">
                <label title={draftOk ? "the Draft graph: its steps and settings, bound to each shot's scene and characters; no takes" : 'this shot has no Draft graph yet (Clay › Draft)'}>
                  <input type="checkbox" data-copy="draft" checked={st.draft && draftOk} disabled={!draftOk || st.busy} onChange={(e) => st.setDraft(e.target.checked)} /> Draft
                </label>
                <label title="the Post: the grade, the effects, the layers by hand, the output settings, its AI steps owed">
                  <input type="checkbox" data-copy="post" checked={st.post} disabled={st.busy} onChange={(e) => st.setPost(e.target.checked)} /> Post
                </label>
                <span className="spacer" />
                <button className="quiet" type="button" onClick={() => st.setPicks(others)} disabled={st.busy || !others.length}>All</button>
                <button className="quiet" type="button" onClick={() => st.setPicks([])} disabled={st.busy || !st.picks.length}>None</button>
              </div>
              <ul className="cs-shots" aria-label="The shots to copy into">
                {rows.map((r) => {
                  const self = r.id === st.from
                  return (
                    <li key={r.id}>
                      <label className={self ? 'self' : ''} title={self ? 'the shot copied from' : r.loose ? 'not on a route' : undefined}>
                        <input type="checkbox" data-shot={r.id} checked={!self && st.picks.includes(r.id)} disabled={self || st.busy} onChange={() => st.toggle(r.id)} />
                        {' '}{r.label}{self ? ' (from)' : r.loose ? ' · not on a route' : ''}
                      </label>
                    </li>
                  )
                })}
              </ul>
              {st.error ? <p className="cs-error" role="alert">{st.error}</p> : null}
            </>
          )}
        </div>
        <div className="foot">
          {st.report ? <button type="button" onClick={() => st.close()}>Done</button> : (
            <>
              <span className="cs-count">{st.busy ? 'Copying…' : `${st.picks.length} shot${st.picks.length === 1 ? '' : 's'}`}</span>
              <button type="button" onClick={() => st.close()} disabled={st.busy}>Cancel</button>
              <button type="button" className="primary" data-testid="copy-go" disabled={!ready} onClick={() => void st.copy()}>Copy ▶</button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
