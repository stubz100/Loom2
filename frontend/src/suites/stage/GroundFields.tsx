// proto04_world PW4 (D276, D269): a ground's, its paths' and a sky's Properties — every value in reach, the forms' ranges the server's.
import type { StageObject } from '../../api/types'
import { api } from '../../api/client'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import { useSession } from '../../store/session'
import { pathLine, type GroundPath, type GroundSpec, type SkySpec } from './ground'
import { PointRows } from './PointRows'
import { SurfaceEditor } from './SurfaceFields'
import { readHorizon } from './skyHorizon'
import { useStage } from './stageStore'
import { SURFACE_START, surfaceLine } from './surface'
import { askPicture } from './surfacePick'

function Num({ label, help, value, min, max, step, onSet, k, off }: { label: string; help?: string; value: number; min: number; max: number; step: number; onSet: (v: number) => void; k: string; off?: boolean }) {
  return <label className="kv"><span>{label}{help ? <> <Help text={help} /></> : null}</span>
    <input type="number" key={value} data-land={k} min={min} max={max} step={step} defaultValue={value} disabled={off} aria-label={label}
      onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && e.target.value.trim()) { const c = Math.min(max, Math.max(min, Number.isInteger(step) ? Math.round(v) : v)); if (c !== value) onSet(c) } }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
}
const Check = ({ label, value, onSet, k, help }: { label: string; value: boolean; onSet: (v: boolean) => void; k: string; help?: string }) =>
  <label className="kv"><span>{label}{help ? <> <Help text={help} /></> : null}</span><input type="checkbox" data-land={k} checked={value} onChange={(e) => onSet(e.target.checked)} /></label>
const Colour = ({ label, value, onSet, k }: { label: string; value: string; onSet: (v: string) => void; k: string }) =>
  <label className="kv"><span>{label}</span><input type="color" data-land={k} value={value} onChange={(e) => onSet(e.target.value)} /></label>

const SHAPES: [GroundSpec['shape'], string][] = [['flat', 'flat'], ['hills', 'hills'], ['dunes', 'dunes'], ['terraces', 'terraces']]

export function GroundFields({ o }: { o: StageObject }) {
  const g = o.ground!, set = (p: Partial<GroundSpec>) => useStage.getState().setGround(o.id, p)
  const drawing = useStage((s) => (s.tool === 'path' ? s.groundPath : null))
  const made = g.shape === 'hills' || g.shape === 'dunes' || g.shape === 'terraces'
  return (<>
    <details className="arrange-fold ground-fold" open data-testid="ground-fold">
      <summary>Ground · {g.shape === 'heights' ? `from ${g.from_name || 'heights'}` : g.shape} <Help text="A ground with a shape: by formula, or taken from a picture's brightness or from what stands on its place (a photograph's relief gives the ground it shows). Its size is above (width and depth in metres). Its middle is always level with the ground's place, so what stands there stands on it. Things dropped, scattered or stood on the surface below take its height." /></summary>
      <label className="kv"><span>shape</span><select data-land="shape" value={g.shape} onChange={(e) => set({ shape: e.target.value as GroundSpec['shape'] })}>
        {SHAPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}{g.n > 1 && <option value="heights">taken from {g.from_name || 'heights'}</option>}</select></label>
      <div className="verbs"><CommandButton id="stage.ground.fromPicture" text /><CommandButton id="stage.ground.fromLowest" text /><CommandButton id="stage.ground.fromHighest" text /></div>
      {g.shape !== 'flat' && <Num k="strength" label="height m" help="From its lowest to its highest." value={g.strength} min={0} max={500} step={0.1} onSet={(strength) => set({ strength })} />}
      {made && <>
        <Num k="size_m" label={g.shape === 'dunes' ? 'dune width m' : 'hill width m'} value={g.size_m} min={0.1} max={1000} step={0.5} onSet={(size_m) => set({ size_m })} />
        <Num k="detail" label="detail" help="Smaller shapes on the large ones: 1 smooth, 6 rough." value={g.detail} min={1} max={6} step={1} onSet={(detail) => set({ detail })} />
        {g.shape === 'dunes' && <Num k="direction_deg" label="wind °" help="The way the wind blows: the long side of a dune faces it." value={g.direction_deg} min={-360} max={360} step={5} onSet={(direction_deg) => set({ direction_deg })} />}
        {g.shape === 'terraces' && <Num k="steps" label="steps" value={g.steps} min={2} max={40} step={1} onSet={(steps) => set({ steps })} />}
        <label className="kv"><span>seed</span><span className="range-row"><input type="number" data-land="seed" min={0} value={g.seed} aria-label="seed" onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 0) set({ seed: n }) }} />
          <button type="button" className="quiet" title="Another ground (the next seed)" onClick={() => set({ seed: g.seed + 1 })}>↻</button></span></label></>}
      {g.shape === 'heights' && <>
        <Num k="smooth" label="smooth" help="The heights evened out, this many passes." value={g.smooth} min={0} max={20} step={1} onSet={(smooth) => set({ smooth })} />
        <Check k="invert" label="upside down" help="A picture's dark parts high instead of its light ones." value={g.invert} onSet={(invert) => set({ invert })} /></>}
      {g.shape !== 'flat' && <>
        <Num k="level_m" label="level middle m" help={say("Level this far from its middle — where the scene plays.", "Level this far from its middle, where people stand.")} value={g.level_m} min={0} max={1000} step={0.5} onSet={(level_m) => set({ level_m })} />
        <Num k="level_soft_m" label="… easing m" help="How far the way out of the level middle to the full shape is." value={g.level_soft_m} min={0} max={1000} step={0.5} onSet={(level_soft_m) => set({ level_soft_m })} />
        <Num k="samples" label="points a side" help="How finely it is drawn, 9 to 257: more follows small shapes and is heavier." value={g.samples} min={9} max={257} step={8} onSet={(samples) => set({ samples })} /></>}
    </details>
    <details className="arrange-fold paths-fold" open data-testid="paths-fold">
      <summary>Paths · {g.paths.length || 'none'} <Help text="Strips lying on the ground: a road, a gravel path, a parking line. Draw a path, then click the ground: each click a point. With the ground picked, a point is dragged in the view; a right-click on one adds another after it or removes it. Each has its width and its own surface, tiled along it." /></summary>
      <div className="verbs"><CommandButton id="stage.ground.path" text /></div>
      {g.paths.map((p) => <PathRow key={p.id} o={o} p={p} drawing={drawing === p.id} />)}
    </details>
  </>)
}

function PathRow({ o, p, drawing }: { o: StageObject; p: GroundPath; drawing: boolean }) {
  const st = useStage.getState(), put = (f: Partial<GroundPath> | null) => st.setGroundPath(o.id, p.id, f)
  const tiled = (s: GroundPath['surface']) => put({ surface: s })
  return (
    <details className="piece-row" data-path={p.id} open>
      <summary>{p.name} <span className="hint">· {p.points.length < 2 ? `${p.points.length} point${p.points.length === 1 ? '' : 's'} — click the ground` : `${pathLine(p).length.toFixed(1)} m · ${surfaceLine(p.surface)}`}</span></summary>
      <label className="kv"><span>name</span><input type="text" key={p.name} defaultValue={p.name} maxLength={80} aria-label="the path's name" onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== p.name) put({ name: n }) }} /></label>
      <Num k="width" label="width m" value={p.width} min={0.02} max={100} step={0.1} onSet={(width) => put({ width })} />
      <Check k="curve" label="curved" value={p.smooth} onSet={(smooth) => put({ smooth })} />
      <Num k="lift" label="above m" help="Over the ground, so the two do not flicker." value={p.lift} min={0} max={2} step={0.01} onSet={(lift) => put({ lift })} />
      <Check k="shown" label="shown" value={p.visible} onSet={(visible) => put({ visible })} />
      {p.points.length > 0 && <details className="arrange-fold points-fold" data-testid="points-fold"><summary>Points · {p.points.length} <Help text="Metres from the ground's middle, x · z." /></summary><PointRows o={o} path={p.id} /></details>}
      <SurfaceEditor value={p.surface} onChange={(s) => tiled(s ?? { ...SURFACE_START })} pickLabel={`${o.name} · ${p.name}`} testId={`path-surface-${p.id}`} />
      <div className="verbs">
        <button type="button" className={`cmd-btn text${drawing ? ' active' : ''}`} onClick={() => { useStage.setState({ groundPath: p.id }); st.setTool(drawing ? 'select' : 'path') }}>{drawing ? 'Done drawing' : 'Draw on'}</button>
        <button type="button" className="cmd-btn text" disabled={!p.points.length} onClick={() => put({ points: p.points.slice(0, -1) })}>Last point away</button>
        <button type="button" className="cmd-btn text" onClick={() => put(null)}>Remove</button>
      </div>
    </details>
  )
}

/** A scene's sky: the thing's own. */
export function SkyFields({ o }: { o: StageObject }) {
  return <SkyForm sky={o.sky!} turn={o.transform.rot[1]} pickLabel={o.name} onSky={(p) => useStage.getState().updateObject(o.id, { sky: { ...(useStage.getState().object(o.id)?.sky ?? o.sky!), ...p } })}
    onTurn={(v) => useStage.getState().setTransform(o.id, { ...o.transform, rot: [0, v, 0] })} />
}

/** A sky's values, wherever it is kept: a scene's thing, or a place's piece in World (D281). */
export function SkyForm({ sky: s, turn, onSky: set, onTurn, pickLabel }: { sky: SkySpec; turn: number; onSky: (p: Partial<SkySpec>) => void; onTurn: (deg: number) => void; pickLabel: string }) {
  const horizonOf = (id: string) => readHorizon(id).then((horizon) => {
    if (horizon !== null) set({ horizon })
    else useSession.getState().toast('No clear horizon in this picture: type where it is', 'info')
  }).catch((e) => useSession.getState().toast(`Its horizon: ${(e as { detail?: string }).detail ?? e}`, 'error'))
  const pick = (kind: 'dome' | 'band') => askPicture(`${pickLabel} · ${kind}`, (id) => set({ kind, asset_id: id }), 'it is the sky')
  return (<>
    <details className="arrange-fold sky-fold" open data-testid="sky-fold">
      <summary>Sky <Help text={say("Behind everything, in the viewport and wherever things show as they look (the animatic, a final's rendered props, a place's own set as the plate). The clay, depth and pose passes have none, so a still or a plate painted from them still paints its own sky from the words.", "What stands behind everything where things show as they look. The clay a picture is made from has none, so the picture takes its sky from the words.")} /></summary>
      <label className="kv"><span>shows</span><select data-land="kind" value={s.kind} onChange={(e) => { const k = e.target.value as SkySpec['kind']; if (k === 'colours' || s.asset_id) set({ kind: k }); else pick(k) }}>
        <option value="colours">colours</option><option value="dome">a picture all round (360°, 2 : 1)</option><option value="band">a wide picture</option></select></label>
      {s.kind !== 'colours' && <div className="kv"><span>picture</span><span className="surface-pic">{s.asset_id && <img src={api.thumbUrl(s.asset_id, 256)} alt="" />}<button type="button" className="cmd-btn text" onClick={() => pick(s.kind as 'dome' | 'band')}>Picture…</button></span></div>}
      <Num k="turn" label="turn °" value={turn} min={-360} max={360} step={1} onSet={onTurn} />
      {s.kind === 'band' && <>
        <Num k="span_deg" label="wide °" help="How much of the view round the picture fills." value={s.span_deg} min={10} max={360} step={5} onSet={(span_deg) => set({ span_deg })} />
        <Num k="horizon" label="its horizon" help="Where the picture's horizon is, from its top (0) to its bottom (1): that line is put at eye level." value={s.horizon} min={0} max={1} step={0.01} onSet={(horizon) => set({ horizon })} />
        {s.asset_id && <div className="verbs"><button type="button" className="cmd-btn text" title="its horizon taken from the picture itself; no model, no job" onClick={() => void horizonOf(s.asset_id!)}>Read its horizon</button></div>}
        <Num k="blend_deg" label="edges °" help="The picture's edges fading into the colours." value={s.blend_deg} min={0} max={60} step={1} onSet={(blend_deg) => set({ blend_deg })} /></>}
      {s.kind !== 'dome' && <><Colour k="top" label="above" value={s.top} onSet={(top) => set({ top })} /><Colour k="horizon_colour" label="horizon" value={s.horizon_colour} onSet={(horizon_colour) => set({ horizon_colour })} />
        <Colour k="below" label="below" value={s.below} onSet={(below) => set({ below })} /></>}
      <Num k="brightness" label="brightness" value={s.brightness} min={0} max={4} step={0.05} onSet={(brightness) => set({ brightness })} />
      <Check k="haze" label="haze" help="What stands far fades into the haze's colour." value={s.haze} onSet={(haze) => set({ haze })} />
      {s.haze && <><Colour k="haze_colour" label="its colour" value={s.haze_colour} onSet={(haze_colour) => set({ haze_colour })} />
        <Num k="haze_from" label="from m" value={s.haze_from} min={0} max={s.haze_to - 0.1} step={1} onSet={(haze_from) => set({ haze_from })} /><Num k="haze_to" label="whole at m" value={s.haze_to} min={s.haze_from + 0.1} max={10000} step={5} onSet={(haze_to) => set({ haze_to })} /></>}
    </details>
  </>)
}
