// proto04_world D277, D281: World › a place › Clay › Sky — the place's sky in three tools, none starting another: a picture all round painted
// from words (D279's form with words and settings of its own), a wide one made in Make (its framing, any image model), and the picture picked
// put on the place as a piece of it — a dome or a wide band, every value of it edited here (D276, D269).
import { useEffect, type ReactNode } from 'react'
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { useSession } from '../../store/session'
import { useWorld } from '../../ui2/world/worldStore'
import { SkyForm } from '../stage/GroundFields'
import { askPicture } from '../stage/surfacePick'
import { Fold, PanoForm } from './PlaceRound'
import { changeSky } from './skyPiece'
import { allRound, isSkyPicture, panoCaps, panoOf, patchPano, roundBusy, skyOf, useRound } from './roundStore'
import './round.css'

type Version = Profile['versions'][number]

export function PlaceSky({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities)
  const jobs = useSession((s) => s.jobs)
  const pano = panoOf(v, caps)
  if (!pano) return null
  const sky = skyOf(v), worn = sky?.sky?.asset_id === pano.sky_asset_id ? sky?.sky?.kind : null   // how the picture above is worn, lit on its button
  const busy = roundBusy(jobs, p.id, v.id).includes('sky'), off = v.state !== 'open'
  return (
    <section className="place-round place-sky" data-testid="place-sky" data-busy={busy ? 'sky' : undefined}>
      <h3>Sky <Help text="What stands behind the place, in every scene that shows it. Make a picture — all round from words, or a wide one in Make — or pick any of the Bin; then put it on as a dome (the whole sphere) or as a wide band over three colours." /></h3>
      {panoCaps(caps) ? <Fold id="sky" title="Make one all round" note={busy ? 'on its way' : undefined} open={!pano.sky_asset_id} help="A sky painted from words as a picture all round, for a dome. Where its two ends meet can show: open it in All round and paint the band there again — a wide band (600 px or so) where the light differs from one end to the other.">
        <PanoForm key={v.id} p={p} v={v} pano={pano} step="sky"><CommandButton id="cast.place.sky.make" className="primary" text /></PanoForm>
      </Fold> : <span className="hint">No model in this build paints a picture all round.</span>}
      <Fold id="sky-wide" title="Make a wide one" open help="An ordinary wide picture with any image model, for a band: Make opens on the sky framing, its words, model, size and the rest yours to change. Its pictures land below the sheet; Use as the sky takes one.">
        <div className="verbs"><CommandButton id="cast.place.sky.wide" text /></div>
      </Fold>
      <Fold id="sky-put" title="Put it on the place" note={sky ? 'on' : undefined} open help="The picture becomes the place's sky, one of its pieces: put on again it takes the place of the one before and keeps the values below. A dome needs a picture twice as wide as high.">
        <div className="round-pick" data-testid="sky-picture">
          {pano.sky_asset_id ? <img src={api.thumbUrl(pano.sky_asset_id, 256)} alt="the sky's picture" /> : <span className="hint">picture: none yet</span>}
          <span className="verbs"><button type="button" className="cmd-btn text" disabled={off} onClick={() => askPicture(`${p.name}: a sky`, (id) => void patchPano(p.id, v.id, { sky_asset_id: id }), "it is the sky's picture, not yet on the place")}>From the Bin…</button>
            <CommandButton id="cast.place.sky.seam" text /></span>
        </div>
        <div className="verbs"><CommandButton id="cast.place.sky.dome" text active={worn === 'dome'} /><CommandButton id="cast.place.sky.band" text active={worn === 'band'} /></div>
      </Fold>
      {sky?.sky && <fieldset className="round-form" disabled={off}>
        <SkyForm sky={sky.sky} turn={sky.transform.rot[1]} onSky={(patch) => void changeSky(p.id, v.id, (o) => ({ ...o, sky: { ...o.sky!, ...patch } }))}
          onTurn={(deg) => void changeSky(p.id, v.id, (o) => ({ ...o, transform: { ...o.transform, rot: [0, deg, 0] } }))} pickLabel={`${p.name}: the sky`} />
        <div className="verbs"><CommandButton id="cast.place.sky.off" text /></div>
      </fieldset>}
    </section>
  )
}

/** Clay's left column on Sky: the place's sky pictures (made as a sky, or all round), the one picked marked. */
export function SkyPictures({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities)
  const bin = useWorld((s) => s.bin)
  const picked = panoOf(v, caps)?.sky_asset_id ?? null
  const list = (bin?.items ?? []).filter((x) => isSkyPicture(x.asset) || allRound(x.asset))
  return (
    <section className="round-pictures" data-testid="sky-pictures">
      <h4>Pictures <span className="hint">({list.length})</span> <Help text="The skies made for this place, and its pictures all round. Click one to take it as the sky's picture; it goes on the place with its button." /></h4>
      {list.map(({ asset }) => <button key={asset.id} type="button" className={`round-tile${asset.id === picked ? ' active' : ''}`} aria-pressed={asset.id === picked} data-asset={asset.id} disabled={v.state !== 'open'}
        title={asset.prompt_text ?? asset.id} onClick={() => { if (asset.id !== picked) void patchPano(p.id, v.id, { sky_asset_id: asset.id }) }}><img src={api.thumbUrl(asset.id, 256)} alt="" loading="lazy" /></button>)}
    </section>
  )
}

/** Sky's centre: the picture as it is, or the place in 3D with its sky on. */
export function SkyCentre({ v, look }: { v: Version; look: ReactNode }) {
  const caps = useSession((s) => s.capabilities)
  const view = useRound((s) => s.view)
  const id = panoOf(v, caps)?.sky_asset_id, on = !!skyOf(v)
  useEffect(() => { if (view === 'look' && !on) useRound.setState({ view: 'picture' }) }, [view, on])
  return (
    <div className="round-centre" data-testid="sky-centre">
      <div className="segmented round-views" role="group" aria-label="the picture, or the place in 3D">
        <button type="button" className={view === 'picture' ? 'active' : ''} aria-pressed={view === 'picture'} onClick={() => useRound.setState({ view: 'picture' })}>Picture</button>
        <button type="button" className={view === 'look' ? 'active' : ''} aria-pressed={view === 'look'} disabled={!on} title={on ? 'The place with its sky' : 'Put it on the place first'} onClick={() => useRound.setState({ view: 'look' })}>In 3D</button>
      </div>
      {view === 'look' && look ? <div className="w-edit-stage w-look" data-testid="world-clay">{look}</div>
        : id ? <img className="sky-picture" src={api.thumbUrl(id, 1024)} alt="the sky's picture" />
        : <div className="w-empty">No sky picture yet: make one, or pick one.</div>}
    </div>
  )
}
