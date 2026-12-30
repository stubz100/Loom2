// proto04_world D279: World › Clay › All round's centre — the picture as a strip that runs on round (dragged left and right: what stands in the
// middle is where the band is taken or what the picture is turned to), the seam's band drawn on it; or, once it stands, the place in 3D.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { useSession } from '../../store/session'
import { panoOf, stripAt, useRound, wrap } from './roundStore'
import './round.css'

type Version = Profile['versions'][number]

export function RoundCentre({ v, look }: { p: Profile; v: Version; look: ReactNode }) {
  const caps = useSession((s) => s.capabilities)
  const view = useRound((s) => s.view)
  const pano = panoOf(v, caps)
  const stands = !!v.pieces?.some((x) => x.id === pano?.piece_id)
  useEffect(() => { if (view === 'look' && !stands) useRound.setState({ view: 'picture' }) }, [view, stands])       // another place, or its piece removed
  return (
    <div className="round-centre" data-testid="round-centre">
      <div className="segmented round-views" role="group" aria-label="the picture, or the place in 3D">
        <button type="button" className={view === 'picture' ? 'active' : ''} aria-pressed={view === 'picture'} onClick={() => useRound.setState({ view: 'picture' })}>Picture</button>
        <button type="button" className={view === 'look' ? 'active' : ''} aria-pressed={view === 'look'} disabled={!stands} title={stands ? 'The place from its middle, at the eye height' : 'Stand it in the place first'} onClick={() => useRound.setState({ view: 'look' })}>3D</button>
      </div>
      {view === 'look' && look ? <div className="w-edit-stage w-look" data-testid="world-clay">{look}</div>
        : pano?.picture_asset_id ? <Strip key={pano.picture_asset_id} asset={pano.picture_asset_id} band={{ at: pano.seam.band_at_deg, deg: (pano.seam.band_px / pano.seam.width) * 360 }} />
        : <div className="w-empty">No picture all round yet: make it from words, paint round a photograph, or pick one.</div>}
    </div>
  )
}

export function Strip({ asset, band }: { asset: string; band: { at: number; deg: number } }) {
  const heading = useRound((s) => s.heading)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; heading: number } | null>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const strip = Math.max(1, w)                                               // the whole circle fills the width
  const bandAt = stripAt(heading, w, strip) + (band.at / 360 + 0.5) * strip, bandW = (band.deg / 360) * strip
  return (
    <div className="round-strip-wrap">
      <div ref={box} className="round-strip" data-testid="round-strip" data-heading={heading} style={{ backgroundImage: `url("${api.thumbUrl(asset, 1024)}")`, backgroundPositionX: `${stripAt(heading, w, strip)}px` }}
        title="Drag it left or right: what stands on the line is its middle"
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, heading } }}
        onPointerMove={(e) => { const d = drag.current; if (d) useRound.setState({ heading: wrap(d.heading - ((e.clientX - d.x) / strip) * 360) }) }}
        onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
        {[-1, 0, 1].map((k) => <span key={k} className="round-band" style={{ left: bandAt - bandW / 2 + k * strip, width: bandW }} />)}
        <span className="round-middle" />
      </div>
      <div className="round-read"><input type="range" min={-180} max={180} step={1} value={heading} aria-label="what stands in the middle, in degrees" onChange={(e) => useRound.setState({ heading: Number(e.target.value) })} />
        <span>{heading}°</span><button type="button" className="quiet" disabled={heading === 0} onClick={() => useRound.setState({ heading: 0 })}>its own middle</button>
        <button type="button" className="quiet" onClick={() => useRound.setState({ heading: 180 })} title="Where the picture's two ends meet">where its ends meet</button></div>
    </div>
  )
}
