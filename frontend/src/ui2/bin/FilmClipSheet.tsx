// D287 (D259's leftover): *Make a clip of it…* — an imported film becomes a clip of the project: the stretch set on its player (From here ·
// To here, or the numbers), the rate, the frame, the sound, and what it is for. One job on the processor; no model runs.
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, http, unwrap } from '../../api/client'
import type { Asset } from '../../api/types'
import { Help } from '../../frame/Help'
import { paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { openShot } from '../forShot'
import { filmCost, filmFrames, filmValues, queueFilmClip, ROWS } from './filmClip'
import { useFilmClip, type FilmUse } from './filmClipStore'

export function FilmClipSheet() {
  const asset = useFilmClip((s) => s.asset)
  return asset ? <Sheet key={asset} id={asset} /> : null
}

const at = (x: number) => Math.round(x * 100) / 100

function Sheet({ id }: { id: string }) {
  const st = useFilmClip()
  const caps = useSession((s) => s.capabilities)
  const params = caps?.params?.film_clip
  const box = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null)
  const [film, setFilm] = useState<Asset | null>(null)
  const [seen, setSeen] = useState<{ seconds: number; w: number; h: number } | null>(null)   // as the player reads it (a telephone's film upright)
  const [blind, setBlind] = useState(false)                                                  // the player cannot show this film (its format)
  const [stretch, setStretch] = useState(false)                                              // the player plays the stretch only
  useEffect(() => { box.current?.focus() }, [])
  useEffect(() => { void unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: id } } })).then((a) => setFilm(a as Asset)).catch(() => undefined) }, [id])
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSession.getState().ask) { e.preventDefault(); e.stopImmediatePropagation(); useFilmClip.getState().close() } }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [])
  const v = filmValues()
  const read = film?.frames && film.fps ? film.frames / film.fps : null
  const seconds = seen?.seconds ?? read
  const own = seen?.w ? { w: seen.w, h: seen.h } : film?.w && film.h ? { w: film.w, h: film.h } : null
  const frames = filmFrames(v, seconds)
  const most = (caps?.film_clip as { most_frames?: number } | undefined)?.most_frames ?? Infinity
  const from = Number(v.start_s), to = Number(v.end_s) || seconds || 0
  const why = Number(v.end_s) > 0 && Number(v.end_s) <= from ? 'it ends before it starts' : frames === 0 ? 'nothing to read there' : frames != null && frames > most ? `up to ${most} frames: a shorter stretch or a lower rate` : null
  const shot = openShot()
  const uses: [FilmUse, string, string][] = [...(shot ? [['shot', `the clip of ${shot.shot.name}`, 'a take of the open shot, in use'] as [FilmUse, string, string]] : []),
    ['new', 'a new shot', shot ? `after ${shot.shot.name}, the clip its clip` : "at the end of Story's route, the clip its clip"], ['bin', 'only the Bin', 'beside the film; it can go to a shot later']]
  const now = () => at(video.current?.currentTime ?? 0)
  const name = String((film?.params as { imported_from?: string } | undefined)?.imported_from ?? '').split(/[\\/]/).pop() || 'the film'
  const play = () => { const el = video.current; if (!el) return; el.currentTime = from; setStretch(true); void el.play().catch(() => undefined) }
  return (
    <div className="modal-backdrop" onClick={() => st.close()}>
      <div ref={box} tabIndex={-1} className="modal ask film-sheet" role="dialog" aria-label="Make a clip of a film" data-testid="film-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="head">
          <span className="film-name" title={name}>A clip of {name}</span> <Help text="The stretch is read into frames of its own: a shot, Frames, Post and an episode's cut read those. The film stays in the Bin as it is. No model runs." />
          <span className="spacer" />
          <button className="quiet" onClick={() => st.close()} title="Close (Esc)" aria-label="Close" disabled={st.busy}><X size={16} /></button>
        </div>
        <div className="body">
          <video ref={video} src={api.fileUrl(`/assets/${id}/file`)} controls preload="metadata" data-testid="film-player" onError={() => setBlind(true)}
            onLoadedMetadata={(e) => { const el = e.currentTarget; if (Number.isFinite(el.duration)) setSeen({ seconds: el.duration, w: el.videoWidth, h: el.videoHeight }) }}
            onTimeUpdate={(e) => { if (stretch && to && e.currentTarget.currentTime >= to) { e.currentTarget.pause(); setStretch(false) } }}
            onSeeking={(e) => { if (stretch && Math.abs(e.currentTarget.currentTime - from) > 0.05) setStretch(false) }} />
          {blind ? <p className="hint">The player cannot show this film; its clip can still be made, its ends typed.</p> : null}
          {seconds ? <div className="film-range" aria-hidden="true"><i style={{ left: `${Math.min(100, (from / seconds) * 100)}%`, right: `${Math.max(0, 100 - (to / seconds) * 100)}%` }} /></div> : null}
          <div className="film-ends">
            <button type="button" data-testid="film-from" disabled={blind} title="The clip starts at the picture the player shows" onClick={() => st.set('start_s', now())}>From here</button>
            <button type="button" data-testid="film-to" disabled={blind} title="The clip ends at the picture the player shows" onClick={() => st.set('end_s', now())}>To here</button>
            <button type="button" className="quiet" disabled={blind} title="Play from its start to its end" onClick={play}>Play the stretch</button>
            <button type="button" className="quiet" title="The whole film again" onClick={() => { st.set('start_s', 0); st.set('end_s', 0) }}>All of it</button>
          </div>
          <RunForm testId="film-run-form" models={[]} model={null} onModel={() => undefined} onChange={st.set} values={v} cost={filmCost(v, frames, own)}
            fields={paramFields(params, ROWS.filter((k) => (k !== 'w' && k !== 'h') || v.size !== 'own'))} />
          <div className="film-use"><span>for</span><span className="segmented" role="group" aria-label="what the clip is for">{uses.map(([k, label, hint]) => (
            <button key={k} type="button" className={st.use === k ? 'active' : ''} aria-pressed={st.use === k} title={hint} onClick={() => useFilmClip.setState({ use: k })}>{label}</button>))}</span></div>
        </div>
        <div className="foot">
          {why ? <span className="film-why" role="status">{why}</span> : null}
          <button type="button" onClick={() => st.close()} disabled={st.busy}>Cancel</button>
          <button type="button" className="primary" data-testid="film-go" disabled={!!why || st.busy || !params} onClick={() => void queueFilmClip()}>Make the clip ▶</button>
        </div>
      </div>
    </div>
  )
}
