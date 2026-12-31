// proto04_world PW2a (D273, D269): a face's surface, every value in reach — clay, a colour, or a Bin picture tiled (its tile's width and
// height in metres, offset, turn, tint, lit or as the picture is). Shared by a block's Properties (its faces) and World's Set (a set's faces).
import { api } from '../../api/client'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import type { StageObject } from '../../api/types'
import { baked, castShown, FACE_NAME, pictureSurface, SURFACE_START, surfaceLine, type BlockFace, type Surface } from './surface'
import { askPicture } from './surfacePick'

const num = (v: string, lo: number, hi: number, dflt: number) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt }

/** One face's surface: its kind, then the kind's values. `null` is clay (the face shows its bake, or the scene's grey). */
export function SurfaceEditor({ value, onChange, pickLabel, testId }: { value: Surface | null; onChange: (s: Surface | null) => void; pickLabel: string; testId?: string }) {
  const s = value
  const put = (p: Partial<Surface>) => onChange({ ...(s ?? SURFACE_START), ...p })
  const pick = () => askPicture(pickLabel, (id) => onChange(pictureSurface(id, s)))
  return (
    <div className="surface-editor" data-testid={testId} data-kind={s?.kind ?? 'clay'}>
      <label className="kv"><span>shows</span>
        <select data-surf="kind" value={s?.kind ?? 'clay'} onChange={(e) => {
          const k = e.target.value
          if (k === 'clay') onChange(null)
          else if (k === 'colour') onChange({ ...(s ?? SURFACE_START), kind: 'colour', under: null })
          else if (s?.asset_id) onChange({ ...s, kind: 'picture', under: null })
          else pick()                                                                 // a picture needs one: the Bin's pick
        }}>
          <option value="clay">clay (nothing)</option><option value="colour">a colour</option><option value="picture">a picture, tiled</option>
          {s?.kind === 'projected' && <option value="projected">a picture, cast from a camera</option>}
          {s?.kind === 'painted' && <option value="painted">{s.asset_id ? 'painted from words' : 'being painted…'}</option>}
        </select></label>
      {s?.kind === 'projected' && <div className="kv"><span>cast <Help text={say("The picture was cast from a camera and baked into this face (the Project fold above casts again). Another kind here replaces the bake; the bake stays in the Bin.", "The picture was cast on this face from a camera. Another kind here takes its place; the picture stays in the Bin.")} /></span>
        <span className="surface-pic">{s.source_asset_id && <img src={api.thumbUrl(s.source_asset_id, 256)} alt="the picture cast" />}{s.asset_id && <img src={api.thumbUrl(s.asset_id, 256)} alt="the face baked" />}</span></div>}
      {s?.kind === 'painted' && s.asset_id && <div className="kv"><span>painted</span><span className="surface-pic"><img src={api.thumbUrl(s.asset_id, 256)} alt="the face painted" /><span className="hint">{s.words}</span></span></div>}
      {s && !baked(s) && <label className="kv"><span>{s.kind === 'picture' ? 'tint' : 'colour'}</span>
        <input type="color" data-surf="colour" value={s.colour} onChange={(e) => put({ colour: e.target.value })} /></label>}
      {s?.kind === 'picture' && <>
        <div className="kv"><span>picture</span><span className="surface-pic">
          {s.asset_id && <img src={api.thumbUrl(s.asset_id, 256)} alt="" />}
          <button type="button" className="cmd-btn text" data-surf="pick" onClick={pick}>Picture…</button></span></div>
        <label className="kv"><span>tile (m)</span><span className="range-row">
          <input type="number" data-surf="tile-w" min={0.01} max={100} step={0.05} value={s.tile_m[0]} aria-label="tile width (m)" onChange={(e) => put({ tile_m: [num(e.target.value, 0.01, 100, 1), s.tile_m[1]] })} />
          <input type="number" data-surf="tile-h" min={0.01} max={100} step={0.05} value={s.tile_m[1]} aria-label="tile height (m)" onChange={(e) => put({ tile_m: [s.tile_m[0], num(e.target.value, 0.01, 100, 1)] })} /></span></label>
        <label className="kv"><span>offset (m)</span><span className="range-row">
          <input type="number" data-surf="off-x" min={-100} max={100} step={0.05} value={s.offset_m[0]} aria-label="offset across (m)" onChange={(e) => put({ offset_m: [num(e.target.value, -100, 100, 0), s.offset_m[1]] })} />
          <input type="number" data-surf="off-y" min={-100} max={100} step={0.05} value={s.offset_m[1]} aria-label="offset up (m)" onChange={(e) => put({ offset_m: [s.offset_m[0], num(e.target.value, -100, 100, 0)] })} /></span></label>
        <label className="kv"><span>turn (°)</span><input type="number" data-surf="turn" min={-360} max={360} step={1} value={s.rotation_deg} onChange={(e) => put({ rotation_deg: num(e.target.value, -360, 360, 0) })} /></label>
      </>}
      {s && <label className="kv"><span>lit <Help text={say("Lit: the scene's lights shade it like the clay. Off: shown as it is — a picture that carries its own light (a photograph of a wall) reads truer unlit.", "Lit: it is shaded like the clay. Off: shown as it is. A picture that carries its own light, a photograph of a wall, reads truer unlit.")} /></span>
        <input type="checkbox" data-surf="lit" checked={s.lit} onChange={(e) => put({ lit: e.target.checked })} /></label>}
    </div>
  )
}

/** D283: what a 3D model shows — its own texture, or the pictures cast onto it; back to its own with one pick (the bakes stay in the Bin). */
export function ModelSurface({ o, onChange }: { o: StageObject; onChange: (next: Record<string, Surface>) => void }) {
  const s = o.surfaces?.all ?? null
  if (!s) return null
  const here = !!castShown(o)
  return (
    <details className="arrange-fold surface-fold" data-testid="model-surface" open>
      <summary>Surface · {here ? surfaceLine(s) : 'its own texture'} <Help text={say("What the model shows in the viewport and the beauty pass: its own texture, or a picture cast onto it (Project, below). The cast is this scene's: the model in the Bin and in World keeps its texture.", "What the model shows: its own texture, or a picture cast on it. A picture cast on it belongs to this arrangement; the model in the Bin and in the Cast keeps its texture.")} /></summary>
      {here ? <>
        <label className="kv"><span>shows</span><select data-surf="kind" value="projected" onChange={(e) => { if (e.target.value === 'own') onChange({}) }}>
          <option value="projected">a picture, cast from a camera</option><option value="own">its own texture</option></select></label>
        <div className="kv"><span>cast</span><span className="surface-pic">{s.source_asset_id && <img src={api.thumbUrl(s.source_asset_id, 256)} alt="the picture cast" />}<img src={api.thumbUrl(s.asset_id!, 256)} alt="the model's bake" /></span></div>
        <label className="kv"><span>lit</span><input type="checkbox" data-surf="lit" checked={s.lit} onChange={(e) => onChange({ all: { ...s, lit: e.target.checked } })} /></label>
      </> : <div className="kv"><span className="hint">the cast was made on another model — cast again on this one</span><button type="button" className="cmd-btn text" onClick={() => onChange({})}>Forget it</button></div>}
    </details>
  )
}

const FACES: ('all' | BlockFace)[] = ['all', 'top', 'bottom', 'front', 'back', 'left', 'right']

/** A block's faces in Properties: all its faces first (under the others), then each one's own. */
export function BlockSurfaces({ surfaces, name, onChange, ground }: { ground?: boolean; surfaces: Record<string, Surface>; name: string; onChange: (next: Record<string, Surface>) => void }) {
  const set = (face: string, s: Surface | null) => { const next = { ...surfaces }; if (s) next[face] = s; else delete next[face]; onChange(next) }
  const own = FACES.filter((f) => surfaces[f]).length
  return (
    <details className="arrange-fold surface-fold" data-testid="block-surfaces" open={own > 0 || undefined}>
      <summary>Surfaces · {own ? `${own} set` : 'clay'} <Help text={say("What each face shows in the viewport and the beauty pass (the animatic, a final's rendered props): a colour or a Bin picture tiled at a size in metres. All its faces is under the others: a face of its own wins. Also: drag a picture from the Bin onto a face in the viewport. The clay, depth and pose passes stay clay, and a still or the plate still paints the scene.", "What each face shows: a colour, or a picture tiled at a size in metres. All its faces is under the others: a face of its own wins. A picture can also be dragged from the Bin onto a face in the view.")} /></summary>
      {(ground ? (['top'] as const) : FACES).map((f) => (                                                    /* PW4: a ground has one face, its top */
        <details key={f} className="surface-face" data-face={f} open={f === 'all' || ground || !!surfaces[f] || undefined}>
          <summary>{ground ? 'the ground' : FACE_NAME[f]} <span className="hint">· {surfaces[f] ? surfaceLine(surfaces[f]) : f === 'all' ? 'clay' : 'as all its faces'}</span></summary>
          <SurfaceEditor value={surfaces[f] ?? null} onChange={(s) => set(f, s)} pickLabel={`${name} · ${FACE_NAME[f]}`} testId={`surface-${f}`} />
        </details>
      ))}
    </details>
  )
}
