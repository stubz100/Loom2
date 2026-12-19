// D263 (was Process › Takes, PO1c D205 · proto02 07 F6): the shot's own takes in Draft's Properties — every clip its version recorded as a take
// (made in Draft, given from the Bin, a multishot's piece, a composition's render), newest first; the one in use is the shot's clip, *Use* on
// another makes it that; a row's right-click opens it on the Frames bench as the shot's take. Every other clip is the Bin's.
import { useEffect, useMemo } from 'react'
import { api } from '../../api/client'
import { showMenu } from '../../frame/ContextMenu'
import { Help } from '../../frame/Help'
import { Pane } from '../../frame/Properties'
import { navigate } from '../../frame/router'
import { shortName } from '../../store/modelCaps'
import { useSession } from '../../store/session'
import { shotTakes, useAnimate } from '../../suites/animate/animateStore'
import { useStory } from '../../suites/story/storyStore'
import '../../suites/animate/animate.css'                              // the take rows' look (Process's list had it)

/** The take on the Frames bench, as the Bin's *Open in Frames* opens a clip (a shot's take: written back as a new take of the shot). */
const openInFrames = (assetId: string) => void import('../frames/framesStore').then(async ({ useFrames }) => {
  if (await useFrames.getState().openOther({ source: 'bin_clip', asset_id: assetId })) navigate({ suite: 'frames' })
})

export function ShotTakes() {
  const s = useStory((x) => x.shot())
  const v = useStory((x) => x.shotVersion())
  const caps = useSession((x) => x.capabilities)
  const clips = useAnimate((x) => x.clips)
  const live = useAnimate((x) => x.clipLive)
  const wanted = useMemo(() => (v?.takes ?? []).filter((t) => t.kind === 'clip').map((t) => t.id).join(','), [v?.takes])
  useEffect(() => { void useAnimate.getState().loadClips(); void useAnimate.getState().loadClipStates() }, [wanted])   // a new take lands: read again
  const takes = useMemo(() => (v ? shotTakes(clips, v, live) : []), [clips, v, live])
  if (!s || !v) return <Pane testId="shot-takes"><span className="hint">No shot open.</span></Pane>
  const open = v.state === 'open'
  return (
    <Pane className="clip-list shot-takes" testId="shot-takes">
      {takes.map((c) => {
        const used = c.id === v.clip_id
        return <div key={c.id} className="clip-item" data-take={c.id} data-in-use={used ? 'true' : undefined}>
          <div className="take-line">
            <span className="clip-row" title={c.prompt || undefined}
              onContextMenu={(e) => showMenu(e, [{ label: 'Open in Frames', disabled: !c.asset_id, run: () => { if (c.asset_id) openInFrames(c.asset_id) } }])}>
              {c.asset_id ? <img src={api.thumbUrl(c.asset_id, 256)} alt="" /> : <span />}
              <span>{c.model_id === 'composition' ? 'rendered in Post' : c.prompt || '(no prompt)'}<small>{c.model_id === 'composition' ? 'the composition' : shortName(c.model_id, caps)} · {c.frames} f @ {c.fps}</small></span>
            </span>
            {used ? <span className="badge in-use" title="The shot's clip — what Post is built on and Episode lays">in use</span>
              : open ? <button type="button" className="quiet" data-use title="This take as the shot's clip — Post offers to bring it in as the draft"
                onClick={() => void useStory.getState().takeFor({ shot_id: s.id, version: v.id, name: s.name }, 'clip', c.id)}>Use</button> : null}
          </div>
        </div>
      })}
      {!takes.length && <span className="hint">No take yet <Help text="Render the stale ▶ makes the draft's takes; For a shot ▸ in the Bin gives one; every clip of the project is in the Bin." /></span>}
    </Pane>
  )
}
