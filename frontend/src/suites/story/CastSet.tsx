// proto01_UIcast CW6 (04 §3–6; D143): a place's set builder on its Cast page — the set picture (the empty place), the set fitted to it and
// drawn over it from the picture's camera (a wall's foot or top dragged fits it, the guessed ones dashed), its kind in one click, its sizes,
// parts and the camera's height as fields, its faces baked (with what the picture saw) and filled, each with its material named.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { markUsed, sep } from '../../frame/commands'
import { showMenu } from '../../frame/ContextMenu'
import { Help } from '../../frame/Help'
import { useSession } from '../../store/session'
import { CROWD_ASPECT, isGround, isVertical, setFaces, SET_KIND_PARTS, SET_KIND_SIZES, type PlaceSetDoc, type SetKind } from '../stage/placeSet'
import { changeKind, dragTo, handles, outlines, rescale, type Handle, type SourceCam } from '../stage/setOverlay'
import { autoBake, faceNoun, makeCrowd, makeWalkers, saveSet, setCamera, setPicture, setStatus, useCrowdForm, useSetBuilder, type PlaceSet, type SetEdit } from './setBuilder'
import { onStoryItem } from './storyCommands'
import { PlaceThingsSheet, ThingRows } from './PlaceThingsSheet'
import { MeshRunForm } from './MeshRunForm'
import { SetFitForm, SetLoopForm, SetPaintForm, SetWords } from './SetRunForms'
import { ModelCards } from '../../frame/ModelCards'
import { defaultFirstItems, imageModelItems } from '../../frame/modelCardItems'
import { defaultModel } from '../../store/modelCaps'

/** D186: the set's painting model — the one card: the FLUX.2-family models that Fill (its Fills, walkers and cleans; its crowds when the
 *  model refines), the Fill default first; the default picked clears the set's own. Saved with the set (`PlaceSet.model_id`). */
function SetModel({ ps, onEdit }: { ps: PlaceSet; onEdit: (edit: SetEdit) => void }) {
  const caps = useSession((s) => s.capabilities)
  const def = defaultModel('inpaint', caps)
  const items = defaultFirstItems(imageModelItems(caps, (c) => ['flux2', 'klein'].includes(c.family) && Array.isArray(c.recipes.inpaint) && c.recipes.inpaint.includes('fill')), def)
  if (!items.length) return null
  return (
    <div className="kv tall set-model" data-testid="set-models">
      <span>painting model <Help text="The model that paints the set: Fill what the picture never saw, the walkers, the clean under its things — and the crowd's first picture when it refines (else the refine default). The Fill default first; FLUX.2 dev follows the faces' words more closely at its Turbo settings, ≈ 3× slower a face." /></span>
      <ModelCards label="painting model" items={items} value={ps.model_id ?? def} onPick={(id) => onEdit((cur) => ({ ...cur, model_id: id === def ? null : id }))} />
    </div>
  )
}

type Version = Profile['versions'][number]
const KINDS: [SetKind, string][] = [['room', 'Room'], ['corridor', 'Corridor'], ['street', 'Street'], ['ground', 'Open ground']]
const SIZE_LABEL: Record<string, string> = { width: 'width', depth: 'depth', height: 'height', length: 'length', pavement: 'pavement', height_l: 'left fronts', height_r: 'right fronts',
  size: 'floor', backdrop: 'backdrop at' }
const PART_LABEL: Record<string, string> = { floor: 'floor', ceiling: 'ceiling', wall_back: 'back wall', wall_left: 'left wall', wall_right: 'right wall', wall_front: 'front wall', road: 'road',
  pavement_left: 'left pavement', pavement_right: 'right pavement', facade_left: 'left fronts', facade_right: 'right fronts', end: 'far end', backdrop: 'backdrop' }
const HANDLE_TIP: Record<string, string> = { back: 'the back wall: drag its foot along the floor', left: 'the left wall: drag its foot', right: 'the right wall: drag its foot',
  top_back: 'the height: drag the top edge', top_left: 'the height: drag the top edge', top_right: 'the height: drag the top edge' }

/** The set with its picture's camera moved (a drag, the height). */
const withCamera = (ps: PlaceSet, cam: SourceCam): PlaceSet => ({ ...ps, sources: ps.sources.map((s, i) => (i === 0 ? { ...s, camera: { ...s.camera, ...cam } } : s)) })
/** K78: a change of the set's geometry made from the set as it is when it is saved (its camera with it). */
const geometry = (fn: (ps: PlaceSetDoc, cam: SourceCam) => { set: PlaceSetDoc; camera: SourceCam }): SetEdit => (cur) => {
  const cam = setCamera(cur)
  if (!cam) return cur
  const r = fn(cur as PlaceSetDoc, cam)
  return withCamera(r.set as PlaceSet, r.camera)
}

export function PlaceSetSection({ p, v }: { p: Profile; v: Version }) {
  const jobs = useSession((s) => s.jobs)
  const baking = useSetBuilder((s) => s.baking)
  const ps = v.place_set ?? null
  const cam = setCamera(ps)
  const pic = ps?.sources[0]?.asset_id ?? setPicture(v)
  const status = setStatus(v, jobs, p.id, baking)
  useEffect(() => { if (ps) autoBake(p.id, v.id, ps) }, [ps, p.id, v.id])
  markUsed('cast.place.fillFace')
  const edit = (next: SetEdit) => void saveSet(next)                       // K78: each edit made from the set the last one left
  const s = ps ? { ...SET_KIND_SIZES[ps.kind], ...ps.sizes } : {}
  const parts = ps ? { ...SET_KIND_PARTS[ps.kind], ...(ps.parts ?? {}) } : {}
  return (
    <section className="place-set">
      <h3>The set <Help text={"A room, a corridor, a street or open ground fitted to the set picture (the place empty, from eye level): MoGe reads the picture's depth, the set's walls and the camera come from it, scaled by the camera's height. Drag a wall's foot or its top on the picture to fit it (the dashed ones were guessed). The picture is then baked onto the faces; Fill paints what it never saw, face by face, with each face's material. The picture looks down the place; the side a shot faces is painted square on here — name what stands along a street's fronts and what its ground is."} /></h3>
      <div className="place-set-row">
        {pic ? <SetOverlay key={pic} pic={pic} ps={ps} cam={cam} assumed={ps?.sources[0]?.assumed ?? []} onEdit={edit} />
          : <div className="set-view empty" onContextMenu={(e) => showMenu(e, [{ cmd: 'cast.place.picture' }])}><span className="hint">set picture: none yet</span></div>}
        <div className="place-set-side">
          <span className={`hint${status.warn ? ' warn' : ''}`} data-status>{status.text}</span>
          {ps && <SetModel ps={ps} onEdit={edit} />}{/* D186: the set's painting model */}
          {ps && cam && <>
            <div className="segmented set-kind" role="group" aria-label="the set's kind">
              {KINDS.map(([k, label]) => <button key={k} type="button" className={ps.kind === k ? 'active' : ''} aria-pressed={ps.kind === k}
                onClick={() => edit(geometry((set, c) => changeKind(set, c, k)))}>{label}</button>)}
            </div>
            <div className="kv set-sizes">
              {Object.keys(SET_KIND_SIZES[ps.kind]).map((k) => <Field key={`${k}${s[k]}`} label={SIZE_LABEL[k] ?? k} value={s[k]} min={0.5} onSet={(x) => edit((cur) => ({ ...cur, sizes: { ...cur.sizes, [k]: x } }))} />)}
              <Field key={`cam${cam.pos[1]}`} label="camera height" value={cam.pos[1]} min={0.2} title="The picture's camera above the floor: the whole fit scales with it (eye level is 1.6 m)"
                onSet={(x) => edit(geometry((set, c) => rescale(set, c, x)))} />
            </div>
            <div className="set-parts">
              {Object.keys(SET_KIND_PARTS[ps.kind]).map((k) => <label key={k} className="chip-toggle"><input type="checkbox" checked={parts[k] !== false}
                onChange={(e) => { const on = e.target.checked; edit((cur) => ({ ...cur, parts: { ...cur.parts, [k]: on } })) }} /> {PART_LABEL[k] ?? k}</label>)}
            </div>
          </>}
          {/* RS2b (D197 G2): each run under its form — the fit's, then the painting's */}
          <SetFitForm p={p} v={v}>{!ps && <CommandButton id="cast.place.picture" text />}<CommandButton id="cast.place.build" text /></SetFitForm>
          {ps && <SetPaintForm p={p} v={v}><CommandButton id="cast.place.fill" text /></SetPaintForm>}
          <div className="verbs">
            <CommandButton id="cast.place.bake" text />
            <CommandButton id="story.cast.bench" text />
            {ps && <CommandButton id="cast.place.clear" text />}
          </div>
        </div>
      </div>
      {ps && ps.faces.some((f) => f.baked_asset_id) && <><h4 className="set-run-head">Crowd and walkers — the loop</h4><SetLoopForm p={p} v={v} /><FaceRows ps={ps} onEdit={edit} /></>}
      {ps && <ThingRows pid={p.id} vid={v.id} ps={ps} />}{/* D180 (W60): the parts that move */}
      {ps && ps.things.length > 0 && <><h4 className="set-run-head">The things' 3D models</h4><MeshRunForm p={p} v={v} kept testId="things-mesh-form" /></>}
      {ps && <SetWords p={p} v={v} />}{/* RS2c (G1, G2): the sentences the set's jobs add to their prompts, the author's to rewrite */}
      <PlaceThingsSheet />
    </section>
  )
}

function Field({ label, value, min, title, onSet }: { label: string; value: number; min: number; title?: string; onSet: (v: number) => void }) {
  return (
    <><span title={title}>{label}</span>
      <span><input type="number" defaultValue={+value.toFixed(2)} min={min} max={200} step={0.05} aria-label={label} title={title}
        onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x) && x >= min && Math.abs(x - value) > 1e-3) onSet(x) }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /> m</span></>
  )
}

/** The picture with the set drawn over it from its camera; a handle dragged previews the set and saves it on release. */
function SetOverlay({ pic, ps, cam, assumed, onEdit }: { pic: string; ps: PlaceSet | null; cam: SourceCam | null; assumed: string[]; onEdit: (edit: SetEdit) => void }) {
  const [size, setSize] = useState<[number, number] | null>(null)
  const [drag, setDrag] = useState<{ h: Handle; set: PlaceSetDoc; camera: SourceCam } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const shown = drag ?? (ps && cam ? { set: ps as PlaceSetDoc, camera: cam } : null)
  const lines = size && shown ? outlines(shown.set, shown.camera, size[0], size[1]) : []
  const hs = size && ps && cam ? handles(ps as PlaceSetDoc, cam, size[0], size[1], assumed) : []
  const at = (e: ReactPointerEvent): [number, number] => { const r = svg.current!.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * size![0], ((e.clientY - r.top) / r.height) * size![1]] }
  const shownHandles = drag && size ? handles(drag.set, drag.camera, size[0], size[1], assumed) : hs
  // review K113: the drag lives on the svg, not on the handle's group — a handle dragged past the picture is no longer drawn, its group went
  // with the pointer's capture, and the drag was lost (never saved, the set left as it was being dragged)
  const dragMove = (e: ReactPointerEvent) => { if (!drag || !ps || !cam || !size) return; const r = dragTo(ps as PlaceSetDoc, cam, size[0], size[1], drag.h, at(e)); if (r) setDrag({ h: drag.h, ...r }) }
  const dragEnd = (e: ReactPointerEvent) => {
    if (svg.current?.hasPointerCapture?.(e.pointerId)) svg.current.releasePointerCapture(e.pointerId)
    if (drag && ps) { const d = drag; onEdit((cur) => withCamera({ ...cur, sizes: d.set.sizes }, d.camera)) /* K78: the drag's sizes and camera, the rest as it is now */ }
    setDrag(null)
  }
  return (
    <div className="set-view" style={size ? { aspectRatio: `${size[0]} / ${size[1]}` } : undefined} data-set={ps?.kind ?? 'none'}
      onContextMenu={(e) => showMenu(e, [{ cmd: 'cast.place.build' }, { cmd: 'cast.place.picture' }, { cmd: 'cast.place.bake' }, { cmd: 'cast.place.fill' }, sep, { cmd: 'cast.place.clear' }])}>
      <img src={api.thumbUrl(pic, 1024)} alt="the set picture" draggable={false} onLoad={(e) => setSize([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} />
      {size && <svg ref={svg} className="set-overlay" viewBox={`0 0 ${size[0]} ${size[1]}`} preserveAspectRatio="none"
        onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={() => setDrag(null)}>
        {lines.filter((o) => o.points.length > 2).map((o) => <polygon key={o.id} className="face" data-face={o.id} points={o.points.map((q) => q.join(',')).join(' ')} />)}
        {shownHandles.map((h) => {
          const live = hs.find((x) => x.id === h.id) ?? h
          return (
            <g key={h.id} className={`handle${h.assumed ? ' assumed' : ''}${drag?.h.id === h.id ? ' on' : ''}`} data-handle={h.id}
              onPointerDown={(e) => { if (e.button !== 0 || !ps || !cam) return; svg.current?.setPointerCapture?.(e.pointerId); setDrag({ h: live, set: ps as PlaceSetDoc, camera: cam }) }}>
              <title>{(HANDLE_TIP[h.id] ?? h.id) + (h.assumed ? ' (guessed — the picture does not show it)' : '')}</title>
              <line className="hit" x1={h.a[0]} y1={h.a[1]} x2={h.b[0]} y2={h.b[1]} />
              <line className="edge" x1={h.a[0]} y1={h.a[1]} x2={h.b[0]} y2={h.b[1]} />
            </g>
          )
        })}
      </svg>}
    </div>
  )
}

/** The baked faces: what the picture saw of each, filled or to fill, and the material each Fill names (D143). D170: a facade is filled as a
 *  flat elevation of its material; unnamed, the place's words paint a view down the street (E46c), so it is marked until named. D172: the
 *  ground outside a room is filled from above; unnamed, its noun paints the wrong ground (a road as asphalt, E48), so it is marked too. */
function FaceRows({ ps, onEdit }: { ps: PlaceSet; onEdit: (edit: SetEdit) => void }) {
  const order = [...ps.faces].sort((a, b) => (a.bad ?? 0) - (b.bad ?? 0))
  const size = new Map(setFaces(ps as PlaceSetDoc).map((f) => [f.id, { w: f.w, h: f.h }]))   // D173: a crowd's stretch is in the face's metres
  return (
    <div className="set-faces" role="list" aria-label="the set's faces">
      {order.map((f) => { const facade = f.id.split('_')[0] === 'facade', ground = isGround(f.id, ps.kind); return (
        <div key={f.id} role="listitem" className={`set-face${f.filled ? ' filled' : ''}`} data-face={f.id}
          onContextMenu={(e) => showMenu(e, [{ cmd: 'cast.place.fillFace', on: onStoryItem({ face: f.id }) }, { cmd: 'cast.place.crowd', on: onStoryItem({ face: f.id }) },
            { cmd: 'cast.place.crowdRemove', on: onStoryItem({ face: f.id }) }, { cmd: 'cast.place.walkers', on: onStoryItem({ face: f.id }) },
            { cmd: 'cast.place.fill' }, { cmd: 'cast.place.bake' }])}>
          {f.texture_asset_id ? <img src={api.thumbUrl(f.texture_asset_id, 256)} alt="" /> : <span className="thumb" />}
          <span className="name">{PART_LABEL[f.id.replace(/_\d+$/, '')] ?? f.id}</span>
          <span className="muted">{f.fill_job_id ? 'filling…' : f.filled ? 'filled' : (f.bad ?? 0) >= 0.002 ? `${Math.round((f.bad ?? 0) * 100)} % to fill` : 'seen'}</span>
          <input type="text" defaultValue={f.material} key={`${f.id}${f.material}`} maxLength={200} aria-label={`${f.id}: its material for the Fill`}
            className={(facade || ground) && !f.material.trim() ? 'want' : undefined}
            placeholder={facade ? 'what stands along it: shop fronts, doors below, windows above' : ground ? 'what it is: worn stone paving slabs' : faceNoun(f.id)}
            title={facade ? "Filled as a flat elevation of what you name here, seen square on. Unnamed, the place's words paint a view down the street"
              : ground ? `Filled from above as what you name here. Unnamed, it is painted as ${faceNoun(f.id)}`
              : "The face's material, named for its Fill (pale ochre plaster, worn terracotta tiles)"}
            onBlur={(e) => { const m = e.target.value.trim(); if (m !== f.material) onEdit((cur) => ({ ...cur, faces: cur.faces.map((x) => (x.id === f.id ? { ...x, material: m } : x)) })) }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
          {isVertical(f.id) && f.texture_asset_id && <FaceCrowd face={f} w={size.get(f.id)?.w ?? 0} h={size.get(f.id)?.h ?? 0} />}
          {isVertical(f.id) && f.texture_asset_id && <FaceWalkers face={f} w={size.get(f.id)?.w ?? 0} h={size.get(f.id)?.h ?? 0} />}
        </div>
      ) })}
    </div>
  )
}

/** D173: a vertical face's crowd — its state, *Crowd ▶* and, open, the stretch (metres from the face's left end, as seen from inside the
 *  set) and who is there. A loop of the face's own texture with people along it, the camera held; Clay and the plate play it. */
function FaceCrowd({ face, w, h }: { face: PlaceSet['faces'][number]; w: number; h: number }) {
  const open = useCrowdForm((s) => s.face === face.id && !s.walkers)
  const c = face.crowd
  const [from, setFrom] = useState(0)
  const [to, setTo] = useState(+Math.min(w, CROWD_ASPECT.usual * h).toFixed(1))
  const [words, setWords] = useState('')
  const [seed, setSeed] = useState('')                                    // RS2c (G2): blank — a new seed each make, said on the job
  const len = to - from, max = +(CROWD_ASPECT.max * h).toFixed(1), min = +(CROWD_ASPECT.min * h).toFixed(1)
  const why = from < 0 || to > w + 0.01 ? `the face is 0–${w.toFixed(1)} m` : len > max + 0.01 ? `at most ${max} m on this face — make two` : len < Math.max(0.5, min) - 0.01 ? `at least ${Math.max(0.5, min)} m` : ''
  const state = c?.status === 'making' ? 'crowd · making…' : c?.status === 'done' ? `crowd · ${c.from_m}–${c.to_m} m` : c?.status === 'failed' ? 'crowd failed' : ''
  return (
    <div className="crowd" data-testid={`crowd-${face.id}`}>
      {state && <span className={`muted${c?.status === 'failed' ? ' failed' : ''}`} title={c?.error ?? undefined}>{state}</span>}
      {!open && c?.status !== 'making' && <button onClick={() => useCrowdForm.setState({ face: face.id })}
        title="People walking along this face — a loop made from the face itself, the camera held (about 4 min). Right-click for more">{c ? 'Crowd again ▶' : 'Crowd ▶'}</button>}
      {open && (
        <div className="crowd-form">
          <label title="metres from the face's left end, as seen from inside the set">from <input type="number" step={0.1} min={0} max={w} value={from} aria-label={`${face.id}: the crowd from (m)`} onChange={(e) => setFrom(+e.target.value)} /></label>
          <label>to <input type="number" step={0.1} min={0} max={w} value={to} aria-label={`${face.id}: the crowd to (m)`} onChange={(e) => setTo(+e.target.value)} /> m</label>
          <input type="text" value={words} maxLength={400} aria-label={`${face.id}: who is there`} placeholder="who is there — shoppers with baskets at the counters" onChange={(e) => setWords(e.target.value)} />
          <label title="The seed of the start picture and its loop; blank draws a new one (shown on the job)">seed <input type="number" min={1} step={1} value={seed} placeholder="new" aria-label={`${face.id}: the crowd' seed`} onChange={(e) => setSeed(e.target.value)} /></label>
          <button className="primary" disabled={!!why} title={why || `${len.toFixed(1)} m of ${face.id}: the picture, then its loop`}
            onClick={() => void makeCrowd(face.id, +from.toFixed(2), +to.toFixed(2), words.trim(), Number(seed) > 0 ? Math.round(Number(seed)) : null).then((ok) => { if (ok) useCrowdForm.setState({ face: null }) })}>Make ▶ ≈ 4 min</button>
          <button onClick={() => useCrowdForm.setState({ face: null })}>Cancel</button>
        </div>
      )}
    </div>
  )
}

/** D174: a vertical face's walkers — its segments (each a loop's walkers, cut out and laid over the face and its crowd), *Walkers ▶* and,
 *  open, the stretch and who walks there. Right-click a segment to remove it. */
function FaceWalkers({ face, w, h }: { face: PlaceSet['faces'][number]; w: number; h: number }) {
  const open = useCrowdForm((s) => s.face === face.id && !!s.walkers)
  const [from, setFrom] = useState(0)
  const [to, setTo] = useState(+Math.min(w, CROWD_ASPECT.usual * h).toFixed(1))
  const [words, setWords] = useState('')
  const [seed, setSeed] = useState('')                                    // RS2c (G2): blank — a new seed each make, said on the job
  const busy = face.walkers.some((x) => x.status === 'making')
  const ex = useSession((s) => s.capabilities?.experimental?.walkers)    // D174: experimental, E53's odds
  const len = to - from, max = +(CROWD_ASPECT.max * h).toFixed(1), min = +(CROWD_ASPECT.min * h).toFixed(1)
  const why = from < 0 || to > w + 0.01 ? `the face is 0–${w.toFixed(1)} m` : len > max + 0.01 ? `at most ${max} m on this face — make two` : len < Math.max(0.5, min) - 0.01 ? `at least ${Math.max(0.5, min)} m` : ''
  return (
    <div className="crowd walkers" data-testid={`walkers-${face.id}`}>
      {face.walkers.map((x) => (
        <span key={x.id} className={`muted seg${x.status === 'failed' ? ' failed' : ''}`} data-walkers={x.id} title={x.error ?? (x.status === 'done' ? `${x.kept} walkers kept, ${x.dropped} people dropped` : undefined)}
          onContextMenu={(e) => { e.stopPropagation(); showMenu(e, [{ cmd: 'cast.place.walkersRemove', on: onStoryItem({ face: face.id, walkers: x.id }) }]) }}>
          {x.status === 'making' ? 'walkers · making…' : x.status === 'done' ? `walkers · ${x.from_m}–${x.to_m} m · ${x.kept}` : 'walkers failed'}
        </span>
      ))}
      {!open && !busy && <button onClick={() => useCrowdForm.setState({ face: face.id, walkers: true })} disabled={ex ? !ex.available : false}
        title={ex && !ex.available ? (ex.why ?? '') : `Shoppers walking in front of this face, laid over the face and its crowd. ${ex?.caveat ?? ''} Right-click a segment to remove it`}>
        {face.walkers.length ? 'Walkers again ▶' : 'Walkers ▶'} <span className="exp">experimental</span></button>}
      {open && (
        <div className="crowd-form">
          <label title="metres from the face's left end, as seen from inside the set">from <input type="number" step={0.1} min={0} max={w} value={from} aria-label={`${face.id}: the walkers from (m)`} onChange={(e) => setFrom(+e.target.value)} /></label>
          <label>to <input type="number" step={0.1} min={0} max={w} value={to} aria-label={`${face.id}: the walkers to (m)`} onChange={(e) => setTo(+e.target.value)} /> m</label>
          <input type="text" value={words} maxLength={400} aria-label={`${face.id}: who walks there`} placeholder="who walks there — shoppers with baskets, in profile" onChange={(e) => setWords(e.target.value)} />
          <label title="The seed of the start picture and its loop; blank draws a new one (shown on the job)">seed <input type="number" min={1} step={1} value={seed} placeholder="new" aria-label={`${face.id}: the walkers' seed`} onChange={(e) => setSeed(e.target.value)} /></label>
          <button className="primary" disabled={!!why} title={why || `${len.toFixed(1)} m of ${face.id}: the picture, its loop, the walkers cut out`}
            onClick={() => void makeWalkers(face.id, +from.toFixed(2), +to.toFixed(2), words.trim(), Number(seed) > 0 ? Math.round(Number(seed)) : null).then((ok) => { if (ok) useCrowdForm.setState({ face: null }) })}>Make ▶ ≈ 6 min</button>
          <button onClick={() => useCrowdForm.setState({ face: null })}>Cancel</button>
        </div>
      )}
    </div>
  )
}
