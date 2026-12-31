// proto05 wave 3 (D300, step 3e): the form of *Cast a picture on it* in a keyframe's clay — the picture as it will be cast, who is left out of
// it, onto what, every setting — and in the Cast the list of what was cast on a place, each to be taken off again.
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import type { Profile, StageObject } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { assetIds, onlyAssets, useDropTarget } from '../frame/drag'
import { Help } from '../frame/Help'
import { Eye } from '../frame/PictureViewer'
import { NumField } from '../suites/stage/NumField'
import { useStage } from '../suites/stage/stageStore'
import { faceLabel } from '../suites/story/CastSet'
import { castsOn, leftOut, PLACE_CAST, takeOff, usePlaceCast, type CastFrom, type CastOn as Cast, type PlaceCastSettings } from '../suites/story/placeCast'
import { useStory } from '../suites/story/storyStore'
import { PickOne } from './BasisPart'
import { useBoard } from './boardStore'
import { Fold } from './clayParts'
import { castFrom, useOnPlace } from './onPlace'
import { useStudio } from './studioStore'

/** The picture as it will lie on the place: the part the camera sees, with whoever is left out cut from it. */
function Preview({ o }: { o: StageObject }) {
  const canvas = useRef<HTMLCanvasElement>(null), [state, setState] = useState<'reading' | 'there' | string>('reading')
  const other = useOnPlace((s) => s.other), outlines = usePlaceCast((s) => s.outlines), standing = usePlaceCast((s) => s.standing), margin = usePlaceCast((s) => s.margin), doc = useStage((s) => s.current)
  const kid = useStudio((s) => s.opened?.keyframe), k = useBoard((s) => s.view?.keyframes.find((x) => x.id === kid))
  const { ref, over } = useDropTarget(onlyAssets, (p) => useOnPlace.setState({ other: assetIds(p)[0] }), () => ({ ok: true, label: 'Cast this one' }))
  useEffect(() => {
    let live = true
    const draw = async (f: CastFrom) => {
      const [{ marks, w, h }, img] = await Promise.all([leftOut(f, { outlines, standing, margin }), import('../suites/stage/project').then((m) => m.loadImage(f.picture))]), c = canvas.current, g = c?.getContext('2d')
      if (!live || !c || !g) return
      c.width = w; c.height = h
      g.drawImage(img, (-f.part.x / f.part.width) * w, (-f.part.y / f.part.height) * h, w / f.part.width, h / f.part.height)
      const px = g.getImageData(0, 0, w, h)
      marks.forEach((x, i) => { if (x) px.data[i * 4 + 3] = 0 })
      g.putImageData(px, 0, 0); setState('there')
    }
    const t = setTimeout(() => void castFrom(o).then((f) => (f ? draw(f) : undefined)).catch((e) => { if (live) setState(String((e as { detail?: string }).detail ?? (e as Error).message ?? e)) }), 300)
    return () => { live = false; clearTimeout(t) }
  }, [o, other, outlines, standing, margin, doc, k?.picture, k?.framing])
  const pic = other ?? k?.picture
  return <div ref={ref} className={`st-cast-pic has-eye${over ? ' over' : ''}${state === 'there' ? '' : ' none'}`} data-testid="cast-preview" data-state={state === 'there' ? 'there' : 'reading'}>
    <canvas ref={canvas} aria-label="the picture as it will be cast" />{state !== 'there' && <span className="st-facts">{state === 'reading' ? 'reading …' : state}</span>}{pic && <Eye id={pic} pen={false} />}</div>
}

const REACHES = [['seen', 'what the camera sees'], ['facing', 'all that is turned to it'], ['all', 'everything']] as const
export function CastOn({ o }: { o: StageObject }) {
  const [pick, setPick] = useState(false), s = usePlaceCast(), other = useOnPlace((x) => x.other), open = useOnPlace((x) => x.open), asked = useOnPlace((x) => x.asked), v = useStory((x) => x.profiles.find((p) => p.id === o.profile_id)?.versions.find((y) => y.id === o.version) ?? x.profiles.find((p) => p.id === o.profile_id)?.versions.at(0)), box = useRef<HTMLDivElement>(null)
  const set = (p: Partial<PlaceCastSettings>) => usePlaceCast.setState(p), both = !!v?.place_set && !!v.pieces?.length
  useEffect(() => { if (asked) box.current?.scrollIntoView({ block: 'nearest' }) }, [asked])
  return <div ref={box} className="st-cast-on" data-testid="cast-on">
    <Fold key={asked} id="cast-on" label="Cast a picture on it" open={open} help="What the keyframe shows is laid onto the place, from the arrangement’s camera: real walls and a real door on what is plain now. It stays with the place, in every keyframe it stands in. The clay and the picture should agree first: look at Both.">
      <Preview o={o} />
      <div className="st-row"><button type="button" aria-expanded={pick} className={pick ? 'active' : ''} title="Out of the Bin; one can be dropped on it too" onClick={() => setPick(!pick)}>Another picture</button>{other ? <button type="button" onClick={() => useOnPlace.setState({ other: null })}>The keyframe’s own picture again</button> : <span className="st-facts">The keyframe’s own picture.</span>}</div>
      {pick && <PickOne now={other} says="Cast this one" onPick={(id) => useOnPlace.setState({ other: id })} />}
      <span className="st-head">Left out of it <Help text="Nobody should be painted onto a wall. What is behind them stays as it is now, so it is grey where nothing was cast yet. For a full wall make a picture without them first, with Change it with words, and cast that one instead: Another picture." /></span>
      <label className="chk"><input type="checkbox" checked={s.outlines} onChange={(e) => set({ outlines: e.target.checked })} /> whoever has an outline in the picture</label>
      <label className="chk"><input type="checkbox" checked={s.standing} onChange={(e) => set({ standing: e.target.checked })} /> whoever and whatever stands before it in the clay</label>
      <div className="st-row">and <NumField label="how much more round them, per cent of the picture’s width" min={0} max={20} step={0.5} digits={1} value={s.margin} onCommit={(x) => set({ margin: Math.max(0, Math.min(20, x)) })} /> % more round them</div>
      {both && <><span className="st-head">Onto</span><div className="segmented" role="group" aria-label="onto what">{([['both', 'All of it'], ['set', 'Its set'], ['pieces', 'Its pieces']] as const).map(([k, l]) => <button key={k} type="button" className={s.onto === k ? 'active' : ''} aria-pressed={s.onto === k} onClick={() => set({ onto: k })}>{l}</button>)}</div></>}
      <Fold id="cast-how" label="How it is cast">
        <label className="kv"><span>reaches <Help text="What the camera sees: only what nothing stands before. All that is turned to it: hidden parts too. Everything: the picture goes through to the far side." /></span>
          <select value={s.reach} onChange={(e) => set({ reach: e.target.value as PlaceCastSettings['reach'] })}>{REACHES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {s.reach !== 'all' && <label className="kv"><span>steepest (°) <Help text="A wall turned further from the camera than this takes nothing: the picture would lie on it stretched." /></span><NumField label="steepest, in degrees" min={10} max={90} step={1} digits={0} value={s.angle} onCommit={(x) => set({ angle: Math.max(10, Math.min(90, x)) })} /></label>}
        <label className="kv"><span>a dot is (m) <Help text="How fine the picture lies on it. Never coarser than what is there." /></span><NumField label="how large a dot of the picture is on the place, in metres" min={0.0005} max={0.2} step={0.001} digits={4} value={s.texel} onCommit={(x) => set({ texel: Math.max(0.0005, Math.min(0.2, x)) })} /></label>
        <label className="kv"><span>largest side</span><select value={s.max} onChange={(e) => set({ max: Number(e.target.value) })}>{[1024, 2048, 4096].map((x) => <option key={x} value={x}>{x} dots</option>)}</select></label>
        {s.onto !== 'set' && !!v?.pieces?.some((p) => p.kind === 'mesh') && <label className="kv"><span>on a 3D model <Help text="As its own picture lies on it is sharpest. A patch for each triangle is for a model without one." /></span>
          <select value={s.layout} onChange={(e) => set({ layout: e.target.value as PlaceCastSettings['layout'] })}><option value="auto">by the model</option><option value="own">as its own picture lies</option><option value="triangles">a patch for each triangle</option></select></label>}
        <label className="chk"><input type="checkbox" checked={s.lit} onChange={(e) => set({ lit: e.target.checked })} /> shaded by the lights <Help text="Off: it looks as the picture does, which has its own light." /></label>
        <div className="st-row"><button type="button" className="quiet" onClick={() => set({ ...PLACE_CAST })}>back to the defaults</button></div>
      </Fold>
      <div className="st-row"><CommandButton id="studio.ownClay.castNow" className="primary" text label={s.busy ?? 'Cast it'} /></div>
    </Fold></div>
}

const where = (c: Cast, v: Profile['versions'][number]): string => {
  const names = [...new Set(c.on.map((x) => (x.piece ? v.pieces?.find((p) => p.id === x.piece)?.name ?? 'a piece' : `the ${faceLabel(x.face)}`)))]
  return names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ')
}
/** In the Cast, at the set of a place: every picture that was cast on it, newest first. */
export function CastList({ p, v }: { p: Profile; v: Profile['versions'][number] }) {
  const busy = usePlaceCast((s) => s.busy), all = castsOn(v), open = v.state === 'open'
  return <Fold id="cast" label="Pictures cast on it" note={all.length ? String(all.length) : 'none'} open={all.length > 0} help="A keyframe’s picture is cast on the place in the keyframe’s clay: pick the place there, and Cast a picture on it. One that is taken off leaves what was there before it.">
    {all.map((c) => <div key={c.key} className="st-lies-row" data-testid="cast-row"><span className="has-eye"><img src={api.thumbUrl(c.picture, 256)} alt="a picture cast on it" draggable={false} /><Eye id={c.picture} among={() => all.map((x) => x.picture)} pen={false} /></span>
      <span>on {where(c, v)}</span><button type="button" className="quiet" aria-label="take it off" title="Take it off: what was there before it comes back" disabled={!open || !!busy} onClick={() => void takeOff(p.id, v.id, c)}><X size={13} /></button></div>)}
    {all.length > 0 && <div className="st-row"><CommandButton id="studio.member.set.again" text label={busy ?? undefined} /></div>}
    {!all.length && <p className="st-facts">None yet. It is done in a keyframe’s clay.</p>}</Fold>
}
