// proto01_UIcast CW6 (04 §3–6; D143): a place's set builder on its Cast page — the set picture (the empty place), the set fitted to it and
// drawn over it from the picture's camera (a wall's foot or top dragged fits it, the guessed ones dashed), its kind in one click, its sizes,
// parts and the camera's height as fields, its faces baked (with what the picture saw) and filled, each with its material named.
import { Paintbrush } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { markUsed, sep, type MenuItem } from '../../frame/commands'
import { showMenu } from '../../frame/ContextMenu'
import { Help } from '../../frame/Help'
import { plainly, say } from '../../frame/say'
import { useSession } from '../../store/session'
import { isGround, setBlocks, setFaces, SET_KIND_PARTS, SET_KIND_SIZES, type PlaceSetDoc, type SetBlock, type SetKind } from '../stage/placeSet'
import { withBlock } from '../stage/setBlocks'
import { SurfaceEditor } from '../stage/SurfaceFields'
import { surfaceLine, type Surface } from '../stage/surface'
import { MenuButton } from '../../frame/CommandButton'
import { changeKind, dragTo, handles, outlines, rescale, type Handle, type SourceCam } from '../stage/setOverlay'
import { autoBake, faceNoun, saveSet, setCamera, setPicture, setStatus, useSetBuilder, type PlaceSet, type SetEdit } from './setBuilder'
import { onStoryItem } from './storyCommands'
import { PlacePieces } from './PlacePieces'
import { PlaceThingsSheet, ThingRows } from './PlaceThingsSheet'
import { MeshRunForm } from './MeshRunForm'
import { SetRack, SetFitForm, SetPaintForm, SetWords } from './SetRunForms'
import { ModelCards } from '../../frame/ModelCards'
import { defaultFirstItems, imageModelItems } from '../../frame/modelCardItems'
import { defaultModel } from '../../store/modelCaps'

/** D186: the set's painting model — the one card: the FLUX.2-family models that Fill (its Fills and cleans), the Fill default first; the default picked clears the set's own. Saved with the set (`PlaceSet.model_id`). */
export function SetModel({ ps, onEdit }: { ps: PlaceSet; onEdit: (edit: SetEdit) => void }) {
  const caps = useSession((s) => s.capabilities)
  const def = defaultModel('inpaint', caps)
  const items = defaultFirstItems(imageModelItems(caps, (c) => ['flux2', 'klein'].includes(c.family) && Array.isArray(c.recipes.inpaint) && c.recipes.inpaint.includes('fill')), def)
  if (!items.length) return null
  return (
    <div className="kv tall set-model" data-testid="set-models">
      <span>painting model <Help text={say("The model that paints the set: Fill what the picture never saw and the clean under its things. The Fill default first; FLUX.2 dev follows the faces' words more closely at its Turbo settings, ≈ 3× slower a face.", "The model that paints what the picture does not show, and what stood behind a thing that was taken out. FLUX.2 dev follows the words of a face more closely and takes about three times as long.")} /></span>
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

/** The kind, the sizes, the parts and the camera's height: what lays the set while it has no blocks of its own. */
export function SetLayout({ ps, cam, onEdit: edit }: { ps: PlaceSet; cam: SourceCam; onEdit: (edit: SetEdit) => void }) {
  const s = { ...SET_KIND_SIZES[ps.kind], ...ps.sizes }, parts = { ...SET_KIND_PARTS[ps.kind], ...(ps.parts ?? {}) }
  return (
    <fieldset className="set-layout" disabled={!!ps.blocks} data-own={ps.blocks ? 'yes' : 'no'}>{/* K8d: its own blocks lay it — these lay nothing until laid from the kind again */}
      {ps.blocks && <span className="hint">its own blocks <Help text="The set keeps its own blocks (moved, sized, added or removed below): its kind, sizes and parts lay nothing while it does. Lay from the kind again (Blocks) goes back to them." /></span>}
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
    </fieldset>
  )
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
  return (
    <section className="place-set">
      <h3>The set <Help text={"A room, a corridor, a street or open ground fitted to the set picture (the place empty, from eye level): MoGe reads the picture's depth, the set's walls and the camera come from it, scaled by the camera's height. Drag a wall's foot or its top on the picture to fit it (the dashed ones were guessed). The picture is then baked onto the faces; Fill paints what it never saw, face by face, with each face's material. The picture looks down the place; the side a shot faces is painted square on here — name what stands along a street's fronts and what its ground is."} /></h3>
      <div className="place-set-row">
        {pic ? <SetOverlay key={pic} pic={pic} ps={ps} cam={cam} assumed={ps?.sources[0]?.assumed ?? []} onEdit={edit} />
          : <div className="set-view empty" onContextMenu={(e) => showMenu(e, [{ cmd: 'cast.place.picture' }])}><span className="hint">set picture: none yet</span></div>}
        <div className="place-set-side">
          <span className={`hint${status.warn ? ' warn' : ''}`} data-status>{status.text}</span>
          {ps && <SetModel ps={ps} onEdit={edit} />}{/* D186: the set's painting model */}
          {ps && cam && <SetLayout ps={ps} cam={cam} onEdit={edit} />}
          {/* RS2b (D197 G2): each run under its form — the fit's, then the painting's */}
          <SetFitForm p={p} v={v}>{!ps && <CommandButton id="cast.place.picture" text />}<CommandButton id="cast.place.editPicture" text /><CommandButton id="cast.place.build" text /></SetFitForm>{/* D273: the picture edited before it is modelled */}
          {!ps && <div className="verbs set-starter"><span className="w-val">or lay one with no picture <Help text="Lay a kind's blocks with no picture, their faces blank — name each face's material, then Fill ▶ paints it whole. Its blocks are moved and sized below." /></span>
            <CommandButton id="cast.place.starter.room" text /><CommandButton id="cast.place.starter.corridor" text /><CommandButton id="cast.place.starter.street" text /><CommandButton id="cast.place.starter.ground" text /></div>}{/* proto04_world WP17: in sight, not a menu */}
          {ps && <SetPaintForm p={p} v={v}><CommandButton id="cast.place.fill" text /></SetPaintForm>}
          <SetRack p={p} v={v} />{/* D235: the set's calculation */}
          <div className="verbs">
            <CommandButton id="cast.place.bake" text />
            {ps && <CommandButton id="cast.place.clear" text />}
          </div>
        </div>
      </div>
      {ps && ps.faces.some((f) => f.baked_asset_id) && <FaceRows ps={ps} onEdit={edit} />}
      {ps && <BlockRows ps={ps} onEdit={edit} />}{/* K8d (D215): the set's blocks */}
      {ps && <SetSurfaces ps={ps} onEdit={edit} name={p.name} />}{/* PW2a (D273): a face's colour or tiled picture */}
      <PlacePieces p={p} v={v} />{/* PW3 (D275): what stands with it */}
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
export function SetOverlay({ pic, ps, cam, assumed, onEdit, menu }: { pic: string; ps: PlaceSet | null; cam: SourceCam | null; assumed: string[]; onEdit: (edit: SetEdit) => void; menu?: () => MenuItem[] }) {
  const [size, setSize] = useState<[number, number] | null>(null)
  const [drag, setDrag] = useState<{ h: Handle; set: PlaceSetDoc; camera: SourceCam } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const shown = drag ?? (ps && cam ? { set: ps as PlaceSetDoc, camera: cam } : null)
  const lines = size && shown ? outlines(shown.set, shown.camera, size[0], size[1]) : []
  const hs = size && ps && cam && !ps.blocks ? handles(ps as PlaceSetDoc, cam, size[0], size[1], assumed) : []   // K8d: its own blocks are sized by their fields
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
    <div className="set-view" style={size ? { aspectRatio: `${size[0]} / ${size[1]}`, '--wide': size[0] / size[1] } as CSSProperties : undefined} data-set={ps?.kind ?? 'none'}
      onContextMenu={(e) => showMenu(e, menu?.() ?? [{ cmd: 'cast.place.build' }, { cmd: 'cast.place.picture' }, { cmd: 'cast.place.bake' }, { cmd: 'cast.place.fill' }, sep, { cmd: 'cast.place.clear' }])}>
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
export function FaceRows({ ps, onEdit, menu, paint }: { ps: PlaceSet; onEdit: (edit: SetEdit) => void; menu?: (face: string) => MenuItem[]; paint?: (face: string) => (() => void) | null }) {
  const order = [...ps.faces].sort((a, b) => (a.bad ?? 0) - (b.bad ?? 0))
  return (
    <div className="set-faces" role="list" aria-label="the set's faces">
      {order.map((f) => { const facade = f.id.split('_')[0] === 'facade', ground = isGround(f.id, ps.kind); return (
        <div key={f.id} role="listitem" className={`set-face${f.filled ? ' filled' : ''}`} data-face={f.id}
          onContextMenu={(e) => showMenu(e, menu?.(f.id) ?? [{ cmd: 'cast.place.fillFace', on: onStoryItem({ face: f.id }) }, { cmd: 'cast.place.fill' }, { cmd: 'cast.place.bake' }])}>
          {f.texture_asset_id ? <img src={api.thumbUrl(f.texture_asset_id, 256)} alt="" /> : <span className="thumb" />}
          <span className="name">{faceLabel(f.id)}</span>
          <span className="muted">{f.fill_job_id ? say('filling…', 'being painted') : f.filled ? say('filled', 'painted') : (f.bad ?? 0) >= 0.002 ? `${Math.round((f.bad ?? 0) * 100)} % ${say('to fill', 'not seen')}` : 'seen'}{paint?.(f.id) && <button type="button" className="quiet" aria-label={`paint the ${faceLabel(f.id)}`} title="Paint this one, as what is written beside it" onClick={() => paint(f.id)?.()}><Paintbrush size={13} /></button>}</span>
          <input type="text" defaultValue={f.material} key={`${f.id}${f.material}`} maxLength={200} aria-label={plainly() ? `${faceLabel(f.id)}: what it is made of` : `${f.id}: its material for the Fill`}
            className={(facade || ground) && !f.material.trim() ? 'want' : undefined}
            placeholder={facade ? 'what stands along it: shop fronts, doors below, windows above' : ground ? 'what it is: worn stone paving slabs' : faceNoun(f.id)}
            title={facade ? say("Filled as a flat elevation of what you name here, seen square on. Unnamed, the place's words paint a view down the street", "Painted as what you write here, seen square on. With nothing written the words of the place paint a view down the street.")
              : ground ? say(`Filled from above as what you name here. Unnamed, it is painted as ${faceNoun(f.id)}`, `Painted from above as what you write here; with nothing written, as ${faceNoun(f.id)}.`)
              : say("The face's material, named for its Fill (pale ochre plaster, worn terracotta tiles)", 'What it is made of: pale ochre plaster, worn terracotta tiles.')}
            onBlur={(e) => { const m = e.target.value.trim(); if (m !== f.material) onEdit((cur) => ({ ...cur, faces: cur.faces.map((x) => (x.id === f.id ? { ...x, material: m } : x)) })) }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
        </div>
      ) })}
    </div>
  )
}

/** PW2a (D273, D269): every face of the set (baked or not) and what it shows over its bake — clay (the bake, the Fill), a colour, or a
 *  Bin picture tiled. Also: in Clay, a picture dragged from the Bin onto the set's face. */
export function SetSurfaces({ ps, onEdit, name }: { ps: PlaceSet; onEdit: (edit: SetEdit) => void; name: string }) {
  const faces = setFaces(ps as PlaceSetDoc)
  const surfaces = ps.surfaces ?? {}
  const own = faces.filter((f) => surfaces[f.id]).length
  const put = (id: string, s: Surface | null) => onEdit((cur) => { const next = { ...(cur.surfaces ?? {}) }; if (s) next[id] = s; else delete next[id]; return { ...cur, surfaces: next } })
  return (
    <details className="set-surfaces" data-testid="set-surfaces" open={own > 0 || undefined}>
      <summary className="set-run-head">Surfaces <span className="hint">{own ? `${own} of ${faces.length}` : 'none'}</span>
        <Help text={say("What a face shows over its bake and its Fill: a colour, or a Bin picture tiled at a size in metres — a floor's boards, a wall's paper. Every scene that shows the set follows. Clay (nothing) shows the bake again. In Clay, a picture dragged from the Bin onto a face does the same.", "What a face shows instead of the picture that was cast on it: a colour, or a picture tiled at a size in metres, a floor's boards, a wall's paper. Wherever the place stands it shows this. Clay takes it off again.")} /></summary>
      {faces.map((f) => (
        <details key={f.id} className="surface-face" data-face={f.id} open={!!surfaces[f.id] || undefined}>
          <summary>{faceLabel(f.id)} <span className="hint">· {surfaceLine(surfaces[f.id] ?? null)} · {+f.w.toFixed(2)}×{+f.h.toFixed(2)} m</span></summary>
          <SurfaceEditor value={surfaces[f.id] ?? null} onChange={(s) => put(f.id, s)} pickLabel={`${name} · ${faceLabel(f.id)}`} testId={`set-surface-${f.id}`} />
        </details>
      ))}
    </details>
  )
}

const BLOCK_PART: Record<string, string> = { floor: 'floor', ceiling: 'ceiling', wall: 'wall', road: 'road', pavement: 'pavement', facade: 'fronts', end: 'far end', backdrop: 'backdrop' }
/** A face's (and its block's) name: the kind's own (back wall, left fronts), else its part and number (wall 2, fronts 3 — K8d). */
export const faceLabel = (id: string): string => PART_LABEL[id] ?? (/_(\d+)$/.test(id) && !id.startsWith('backdrop_') ? `${BLOCK_PART[id.split('_')[0]] ?? id.split('_')[0]} ${id.split('_').pop()}` : PART_LABEL[id.replace(/_\d+$/, '')] ?? id)
const blockLabel = (b: SetBlock): string => faceLabel(b.id)
/** K8d (D215, proto03 18 §4.2): the set's blocks — each one's place, size and turn as fields (metres, degrees); the first edit writes the
 *  set's own blocks. Added from the head (a wall, a slab, a row of fronts), removed from a row's right-click; *Lay from the kind again*
 *  drops the set's own. While the set keeps its own, its kind, sizes and parts above lay nothing. */
export function BlockRows({ ps, onEdit }: { ps: PlaceSet; onEdit: (edit: SetEdit) => void }) {
  const open = useSetBuilder((s) => s.block)
  const blocks = setBlocks(ps as PlaceSetDoc)
  const own = !!ps.blocks
  const num = (b: SetBlock, label: string, value: number, put: (v: number) => Partial<SetBlock>, min = -500) => (
    <label key={label} className="set-block-num">{label}<input type="number" step={0.05} min={min} max={500} defaultValue={+value.toFixed(3)} key={`${b.id}${label}${value}`} aria-label={`${b.id}: ${label}`}
      onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x) && x >= min && Math.abs(x - value) > 1e-4) onEdit((cur) => withBlock(cur, b.id, put(x))) }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /></label>)
  return (
    <div className="set-blocks" data-testid="set-blocks" data-own={own ? 'yes' : 'no'}>
      <h4 className="set-run-head">Blocks <span className="hint">{blocks.length} · {own ? 'its own' : 'laid from its kind'}</span>
        <Help text={say("The set is made of blocks: each part a box whose side facing the space is a face — baked, filled and named as one. Move, size and turn a block by its fields, add a wall, a slab or a row of fronts, or remove one from its right-click; the first change makes the blocks the set's own (its kind and sizes then lay nothing). Lay from the kind again goes back.", "Every part of the set is a block, and its side that faces the space is a face with a name. A block can be moved, sized, turned, added, and removed with a right-click. After the first change the blocks are the set's own: its kind and sizes no longer lay them, until they are laid from the kind again.")} />
        <MenuButton label="Add a block" text items={() => [{ cmd: 'cast.place.block.add.wall' }, { cmd: 'cast.place.block.add.slab' }, { cmd: 'cast.place.block.add.front' }]} />
        {own && <CommandButton id="cast.place.blocks.relay" text />}</h4>
      {blocks.map((b) => (
        <div key={b.id} className={`set-block${open === b.id ? ' open' : ''}`} data-block={b.id}
          onContextMenu={(e) => showMenu(e, [{ cmd: 'cast.place.block.remove', on: onStoryItem({ block: b.id }) }, { cmd: 'cast.place.blocks.relay' }])}>
          <button className="set-block-name quiet" onClick={() => useSetBuilder.setState({ block: open === b.id ? null : b.id })}
            title={`${b.id} — a ${BLOCK_PART[b.part] ?? b.part} block, ${b.size.map((x) => x.toFixed(2)).join(' × ')} m; click: its fields`}>{blockLabel(b)}</button>
          <span className="muted">{b.size.map((x) => +x.toFixed(2)).join(' × ')} m</span>
          {open === b.id && <div className="set-block-fields">
            {num(b, 'x', b.pos[0], (v) => ({ pos: [v, b.pos[1], b.pos[2]] }))}{num(b, 'y', b.pos[1], (v) => ({ pos: [b.pos[0], v, b.pos[2]] }))}{num(b, 'z', b.pos[2], (v) => ({ pos: [b.pos[0], b.pos[1], v] }))}
            {num(b, 'width', b.size[0], (v) => ({ size: [v, b.size[1], b.size[2]] }), 0.01)}{num(b, 'height', b.size[1], (v) => ({ size: [b.size[0], v, b.size[2]] }), 0.01)}{num(b, 'depth', b.size[2], (v) => ({ size: [b.size[0], b.size[1], v] }), 0.01)}
            {num(b, 'turn °', ((b.yaw ?? 0) * 180) / Math.PI, (v) => ({ yaw: (v * Math.PI) / 180 }), -360)}
          </div>}
        </div>
      ))}
    </div>
  )
}
