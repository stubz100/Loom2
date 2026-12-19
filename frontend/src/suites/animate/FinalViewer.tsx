// AP1 thin / AE2 / AE3 (proto01_animate 20 §2, D114): Animate's Final level — the composition's frames in the viewer, scrubbed by the
// slider and the transport (commands, D32), played from the page's cache, the chip saying how much is cached (a number alone, UX9 U2).
// A drag on the frame moves the selected layer (one `layer.nudge`), or draws a mask with the rectangle / ellipse tool (one `layer.addMask`),
// or, with the points tool, clicks lay a shape's points (one `mask.new`). The selected layer's masks are drawn over the frame (UX9 U3), the
// selected one brighter, its points draggable (one `mask.setVertex` each). The lanes under the transport are the layers' bars (AE2d). The
// Before toggle shows the frame with every effect off (AE3).
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { api } from '../../api/client'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { showMenu } from '../../frame/ContextMenu'
import { LaneSwitches } from './FinalEditor'
import { layerMenu } from './layerMenu'
import { onlyAssets, useDropTarget } from '../../frame/drag'
import { useSession } from '../../store/session'
import { fmtTime } from './animateStore'
import { chainXf, chipText, postSize, deltaToLayer, layerXf, maskPathD, snapTime, toLayerPx, useComposition, xfAttr, xfScale, type Xf } from './compositionStore'
import { Timeline as TimelineView, TransportBar, type BarDrag, type TLRow } from './Timeline'

interface Drag { x0: number; y0: number; dx: number; dy: number; box: DOMRect; vbox: DOMRect }                 // the frame's and the view's boxes at the press
interface VertexDrag { uid: number; index: number; x0: number; y0: number; dx: number; dy: number }

/** D224 (PO4b): Widen's room on the viewer — the frame (shown at half size meanwhile) inside a dashed box of the grown canvas; a handle on
 *  each edge drags that side out (in the Post's pixels), even keeps one share on every side; each axis at most half the frame again. */
const ev = (v: number): number => 2 * Math.floor(v / 2)                  // even pixels, as the route keeps them (T8: the size shown is the size run)
function WidenFrame({ w, h }: { w: number; h: number }) {
  const sides = useComposition((s) => s.widenSides) ?? [0, 0, 0, 0]
  const even = useComposition((s) => s.widenEven)
  const max = useSession((s) => (s.capabilities?.stage as { layer_passes?: Record<string, { max?: number | null }> } | undefined)?.layer_passes?.widen?.max) ?? 0.5
  const svg = useRef<SVGSVGElement>(null)
  const [press, setPress] = useState<{ side: number; x: number; y: number; from: number[] } | null>(null)
  const [l, t, r, b] = sides
  const set = (side: number, v: number, from: number[]) => {
    const dim = side % 2 === 0 ? w : h
    if (even) {                                                          // one share on every side: the shape kept
      const f = Math.max(0, Math.min(max / 2, v / dim))
      useComposition.getState().setWidenSides([ev(f * w), ev(f * h), ev(f * w), ev(f * h)])
      return
    }
    const other = from[(side + 2) % 4]
    const next = [...from] as [number, number, number, number]
    next[side] = ev(Math.max(0, Math.min(dim * max - other, v)))
    useComposition.getState().setWidenSides(next)
  }
  const onMove = (e: ReactPointerEvent) => {
    if (!press || !svg.current) return
    const box = svg.current.getBoundingClientRect()                         // the picture fitted in it (viewBox meet), the box drawn at half size
    const k = 1 / Math.min(box.width / w, box.height / h)                  // screen px → the Post's px
    const dx = (e.clientX - press.x) * k, dy = (e.clientY - press.y) * k
    const out = [-dx, -dy, dx, dy][press.side]                             // outward from that edge
    set(press.side, press.from[press.side] + out, press.from)
  }
  const handle = (side: number, cx: number, cy: number) => {
    const horiz = side % 2 === 0, s = Math.max(10, Math.min(w, h) * 0.045)
    return <rect key={side} className="widen-handle" data-widen-side={['left', 'top', 'right', 'bottom'][side]} x={cx - (horiz ? s / 3 : s)} y={cy - (horiz ? s : s / 3)}
      width={horiz ? (s * 2) / 3 : s * 2} height={horiz ? s * 2 : (s * 2) / 3} rx={s / 6}
      onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); setPress({ side, x: e.clientX, y: e.clientY, from: [l, t, r, b] }) }}
      onPointerMove={onMove} onPointerUp={(e) => { setPress(null); try { (e.currentTarget as Element).releasePointerCapture(e.pointerId) } catch { /* released */ } }}>
      <title>{`Drag the ${['left', 'top', 'right', 'bottom'][side]} edge out${even ? ' (even: every side with it)' : ''}`}</title></rect>
  }
  const X0 = -l, Y0 = -t, X1 = w + r, Y1 = h + b
  return (
    <svg ref={svg} className="widen-frame" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" data-widen-frame={[l, t, r, b].join(',')}>
      <path className="widen-room" fillRule="evenodd" d={`M${X0},${Y0}H${X1}V${Y1}H${X0}Z M0,0V${h}H${w}V0Z`} />
      <rect className="widen-outline" x={X0} y={Y0} width={X1 - X0} height={Y1 - Y0} />
      {handle(0, X0, h / 2)}{handle(1, w / 2, Y0)}{handle(2, X1, h / 2)}{handle(3, w / 2, Y1)}
    </svg>
  )
}

export function FinalViewer() {
  const finalId = useComposition((s) => s.finalId)
  const final = useComposition((s) => s.final)
  const comp = useComposition((s) => s.comp)
  const shown = useComposition((s) => s.shown)
  const frame = useComposition((s) => s.frame)
  const playing = useComposition((s) => s.playing)
  const filled = useComposition((s) => s.filled)
  const fetching = useComposition((s) => s.fetching)
  const error = useComposition((s) => s.error)
  const busy = useSession((s) => Object.values(s.jobs).some((j) => j.status === 'running'))
  const selected = useComposition((s) => s.selected)
  const selName = useComposition((s) => s.layers.find((l) => l.id === s.selected)?.name)
  const editing = useComposition((s) => s.busy)                           // an edit in flight (the engine round-trip and the reloads)
  const maskTool = useComposition((s) => s.maskTool)
  const before = useComposition((s) => s.before)
  const repairArea = useComposition((s) => s.repairArea)                    // D207 (PO4a): Repair's box over the frame
  const facePick = useComposition((s) => s.facePick)                        // D208 (PO5b): Face's person over the frame
  const passScope = useComposition((s) => s.passScope)
  const passPreset = useComposition((s) => s.passPreset)
  const widening = useComposition((s) => s.passPreset === 'widen' && s.editorTab === 'passes' && s.selected !== null   // D224 (PO4b): the frame shrunk, its room's handles
    && (s.passScope === 'below' || !!s.processingOf(s.selected)))
  const compare = useComposition((s) => s.compare)                        // PO2c (D204, S4): the picture against itself without the picked layer
  const compareUrl = useComposition((s) => s.compareUrl)
  const wipe = useComposition((s) => s.wipe)
  const [wiping, setWiping] = useState(false)
  const img = useRef<HTMLImageElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const poly = useComposition((s) => s.poly)                               // the points tool's points so far, in comp pixels (the store clears them with the tool)
  const props = useComposition((s) => s.props)
  const parentXfs = useComposition((s) => s.parentXfs)
  const xf = useMemo(() => chainXf(layerXf(props), parentXfs), [props, parentXfs])     // review K116: under its parents' (a matte under her)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [settling, setSettling] = useState<{ dx: number; dy: number } | null>(null)   // viewport check: a move shown where it was dropped until it is applied
  useEffect(() => { const t = window.setInterval(() => void useComposition.getState().tick(), 250); return () => window.clearInterval(t) }, [])
  // PO2b (D204, S2): a picture or a clip of the Bin dropped on the viewer — a layer of its own right above the picked layer (the top when none)
  const { ref: dropRef, over: dropOver } = useDropTarget((p) => !!useComposition.getState().comp && onlyAssets(p) && p.items.length === 1 && p.items[0].media !== 'mesh',
    (p) => { const it = p.items[0]; void useComposition.getState().addLayer(it.media === 'video' ? 'clip' : 'still', { asset_id: it.id }) },
    (p) => (onlyAssets(p) && p.items.length === 1 && p.items[0].media !== 'mesh' ? { ok: true, label: `A layer above ${selName ?? 'the stack'}` } : { ok: false, reason: 'One picture or clip of the Bin makes a layer' }))
  useEffect(() => () => useComposition.getState().togglePlay(false), [])
  useEffect(() => { if (compare !== 'off' && !playing && selected !== null) void useComposition.getState().loadCompare() }, [compare, frame, selected, comp?.revision, playing, shown?.side])
  const wipeAt = (e: ReactPointerEvent<HTMLDivElement>) => { const r = view.current?.getBoundingClientRect(); if (r && r.width) useComposition.getState().setWipe((e.clientX - r.left) / r.width) }
  useEffect(() => {                                                       // Esc drops the points tool's shape
    if (maskTool !== 'poly') return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') useComposition.getState().setMaskTool('off') }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [maskTool])
  // the image element fills the view and the picture is centred in it (object-fit contain): where the picture is, in client pixels
  const ps = final ? postSize(final, comp) : { w: 1, h: 1 }                 // D206: the Post's size (grown for Detail)
  const picture = (box: DOMRect) => pictureRect(box, ps.w, ps.h)
  const scaleOf = () => { const el = img.current; return el && final ? picture(el.getBoundingClientRect()).scale : 1 }
  // AE2: a drag on the frame — the selected layer moved (one `layer.nudge` in comp pixels on release; her matte follows, parented to her),
  // or, with a mask tool on, a rectangle or ellipse mask drawn (AE2c); with the points tool, a click lays a point (UX9 U3)
  const onDown = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (selected === null || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const box = e.currentTarget.getBoundingClientRect()
    setDrag({ x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, box, vbox: view.current?.getBoundingClientRect() ?? box })
  }
  const onMove = (e: ReactPointerEvent<HTMLImageElement>) => { if (drag) setDrag({ ...drag, dx: e.clientX - drag.x0, dy: e.clientY - drag.y0 }) }
  const onUp = (e: ReactPointerEvent<HTMLImageElement>) => {
    if (!drag) return
    const pic = picture(drag.box), scale = pic.scale
    setDrag(null)
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* already released */ }
    const cp = useComposition.getState()
    if (maskTool === 'object') {                                                      // D116: a click names the thing to matte (layer pixels)
      if (Math.abs(drag.dx) > 3 || Math.abs(drag.dy) > 3) return
      void cp.objectMatte(toLayer([(drag.x0 - pic.left) * scale, (drag.y0 - pic.top) * scale]))
      return
    }
    if (maskTool === 'poly') {
      if (Math.abs(drag.dx) > 3 || Math.abs(drag.dy) > 3) return                     // a drag is not a point
      const x = (drag.x0 - pic.left) * scale, y = (drag.y0 - pic.top) * scale
      const first = poly[0]
      if (first && poly.length >= 3 && Math.hypot(first[0] - x, first[1] - y) * (1 / scale) < 10) { void cp.addPolyMask(poly.map(toLayer)); cp.setMaskTool('off'); return }
      cp.setPoly([...poly, [x, y]])
      return
    }
    if (maskTool === 'pick') {                                                       // D208 (PO5b): Face's person — a click on their head, in the Post's pixels
      if (Math.abs(drag.dx) > 3 || Math.abs(drag.dy) > 3) return
      cp.setFacePick([Math.max(0, (drag.x0 - pic.left) * scale), Math.max(0, (drag.y0 - pic.top) * scale), cp.frame])
      cp.setMaskTool('off')
      return
    }
    if (maskTool === 'area') {                                                       // D207 (PO4a): Repair's box, in the Post's pixels
      const x = Math.min(drag.x0, drag.x0 + drag.dx) - pic.left, y = Math.min(drag.y0, drag.y0 + drag.dy) - pic.top
      const w = Math.abs(drag.dx), h = Math.abs(drag.dy)
      if (w >= 4 && h >= 4) { cp.setRepairArea([Math.max(0, x * scale), Math.max(0, y * scale), w * scale, h * scale]); cp.setMaskTool('off') }
      return
    }
    if (maskTool !== 'off') {
      const x = Math.min(drag.x0, drag.x0 + drag.dx) - pic.left, y = Math.min(drag.y0, drag.y0 + drag.dy) - pic.top
      const w = Math.abs(drag.dx), h = Math.abs(drag.dy)
      if (w >= 4 && h >= 4) {                                     // review K116: EffectCraft keeps a mask in the layer's own pixels — the drawn box mapped there
        const corners = ([[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as [number, number][]).map((q) => toLayer([q[0] * scale, q[1] * scale]))
        if (maskTool === 'rect') void cp.addPolyMask(corners)          // exact under any move, scale, turn or parent
        else {                                                    // an ellipse: its box in the layer (exact without a turn)
          const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
          void cp.addMask([Math.round(Math.min(...xs)), Math.round(Math.min(...ys)), Math.round(Math.max(...xs) - Math.min(...xs)), Math.round(Math.max(...ys) - Math.min(...ys))], maskTool)
        }
        cp.setMaskTool('off')
      }
      return
    }
    const dx = Math.round(drag.dx * scale), dy = Math.round(drag.dy * scale)
    if (dx || dy) { setSettling({ dx: drag.dx, dy: drag.dy }); void cp.nudge(dx, dy).finally(() => setSettling(null)) }
  }
  const onDouble = () => { if (maskTool === 'poly' && poly.length >= 3) { void useComposition.getState().addPolyMask(poly.map(toLayer)); useComposition.getState().setMaskTool('off') } }
  // masks are in the layer's own pixels; review K116: placed by the layer's transform at the playhead (position, anchor, scale, rotation)
  // under its parents' transforms
  const toLayer = (p: [number, number]): [number, number] => toLayerPx(xf, p)
  if (!finalId || !final) {
    return <div className="anim-stage final-viewer"><div className="anim-view"><div className="anim-empty"><h2>Final</h2>no final for this shot yet <Help text="Clay › Draft's Layered starter makes it (D267): the scene split into layers, its plate, each figure performed and matted, assembled; then its composition, opened here." /></div></div></div>
  }
  if (!comp) {
    return <div className="anim-stage final-viewer" data-final={final.id}><div className="anim-view"><div className="anim-empty"><h2>{final.name}</h2>no composition yet — Clay › Draft's Final shot tab makes it</div></div></div>
  }
  const n = final.frames
  const ghost = drag && (maskTool === 'rect' || maskTool === 'ellipse' || maskTool === 'area')
    ? { left: Math.min(drag.x0, drag.x0 + drag.dx) - drag.vbox.left, top: Math.min(drag.y0, drag.y0 + drag.dy) - drag.vbox.top, width: Math.abs(drag.dx), height: Math.abs(drag.dy) } : null
  const side = shown?.side ?? 'half'
  return (
    <div ref={dropRef} className={`anim-stage final-viewer${dropOver ? ' drop-over' : ''}`} data-final={final.id} data-editing={editing ? 'true' : undefined}>
      <div ref={view} className={`anim-view final-view${maskTool !== 'off' ? ' masking' : ''}`}>
        {shown ? <div className={`frame-box${widening ? ' widening' : ''}`}>
          <img ref={img} className={`final-frame ${selected !== null ? 'movable' : ''}`} src={before ?? shown.url} alt="" draggable={false} data-side={shown.side} data-before={before ? 'true' : undefined}
            title={selected !== null ? (maskTool === 'poly' ? 'Click the points of the shape; click the first again to close' : maskTool === 'object' ? `Click the thing on ${selName ?? 'the layer'} to matte` : maskTool === 'area' ? 'Drag a box around what Repair should paint out' : maskTool === 'pick' ? 'Click the head of the person whose face to make' : maskTool !== 'off' ? `Drag to draw the ${maskTool === 'rect' ? 'rectangle' : 'ellipse'} mask on ${selName ?? 'the layer'}` : `Drag to move ${selName ?? 'the selected layer'}`) : undefined}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)} onDoubleClick={onDouble} />
          {selected !== null && <MaskOverlay w={ps.w} h={ps.h} xf={xf} poly={poly} scaleOf={scaleOf} />}
          {repairArea && passPreset === 'repair' && <svg className="repair-area" viewBox={`0 0 ${ps.w} ${ps.h}`} preserveAspectRatio="xMidYMid meet" data-repair-box>
            <rect x={repairArea[0]} y={repairArea[1]} width={repairArea[2]} height={repairArea[3]} /></svg>}
          {widening && <WidenFrame w={ps.w} h={ps.h} />}
          {facePick && (passPreset === 'face' || passPreset === 'lipsync') && passScope === 'below' && <svg className="face-pick" viewBox={`0 0 ${ps.w} ${ps.h}`} preserveAspectRatio="xMidYMid meet" data-face-marker={facePick[2] === frame ? 'here' : 'elsewhere'}>
            <circle cx={facePick[0]} cy={facePick[1]} r={Math.max(6, ps.h * 0.03)} /><text x={facePick[0] + Math.max(8, ps.h * 0.035)} y={facePick[1]} fontSize={Math.max(10, ps.h * 0.03)}>frame {facePick[2]}</text></svg>}
          {(compare === 'wipe' || compare === 'diff') && compareUrl && <img className={`final-frame compare-b ${compare}`} src={compareUrl} alt="" draggable={false} data-compare={compare}
            style={compare === 'wipe' ? { clipPath: `inset(0 0 0 ${wipe * 100}%)` } : undefined} />}
          {compare === 'wipe' && compareUrl && <div className={`wipe-handle${wiping ? ' dragging' : ''}`} style={{ left: `${wipe * 100}%` }} title="Drag the line: left the picture with the layer, right without it"
            onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setWiping(true); wipeAt(e) }} onPointerMove={(e) => { if (wiping) wipeAt(e) }}
            onPointerUp={(e) => { setWiping(false); try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* released */ } }} />}
          {compare === 'side' && compareUrl && <div className="compare-side" data-compare="side">
            <figure><img src={shown.url} alt="" draggable={false} /><figcaption>with {selName ?? 'the layer'}</figcaption></figure>
            <figure><img src={compareUrl} alt="" draggable={false} /><figcaption>without</figcaption></figure></div>}
          {compare !== 'off' && compare !== 'side' && <span className="compare-tags"><span>with {selName ?? 'the layer'}</span><span>{compare === 'diff' ? 'the difference' : 'without'}</span></span>}
          {compare !== 'off' && selected === null && <div className="anim-overlay">pick a layer: the compare shows the picture without it</div>}
        </div> : <div className="anim-overlay">loading the first frame…</div>}
        {ghost ? <div className={`mask-ghost ${maskTool}`} style={ghost} /> : drag && maskTool === 'off' && (drag.dx || drag.dy) ? <div className="drag-ghost" style={{ transform: `translate(${drag.dx}px, ${drag.dy}px)` }}><span>{selName}: {Math.round(drag.dx)}, {Math.round(drag.dy)} px</span></div>
          : settling ? <div className="drag-ghost settling" style={{ transform: `translate(${settling.dx}px, ${settling.dy}px)` }}><span>{selName}: moving…</span></div> : null}
        <span className="final-chip" data-side={side} data-busy={busy ? 'true' : undefined} data-fetching={fetching ? 'true' : undefined}
          title={`${Math.round((100 * filled) / Math.max(1, n))} % of the shot cached for playback · shown at ${side === 'full' ? 'full size' : 'half size'}${busy ? ' · a job runs: frames on demand only' : ''}${before ? ' · before: every effect off' : ''}`}>
          {before ? 'before' : chipText({ filled, final })}</span>
        {error && <div className="anim-overlay err">preview: {error}</div>}
      </div>
      <TransportBar className="final-transport" frame={frame} last={n - 1} playing={playing} onFrame={(f) => useComposition.getState().setFrame(f)} counter={`frame ${frame} / ${n - 1} · ${fmtTime(frame, final.rate)}`}>
        <CommandButton id="anim.final.before" active={!!before} />
        <CommandButton id="anim.final.compare.wipe" active={compare === 'wipe'} /><CommandButton id="anim.final.compare.side" active={compare === 'side'} /><CommandButton id="anim.final.compare.diff" active={compare === 'diff'} />
        <span className="hint" data-comp-state>composition · revision {comp.revision}{comp.stale ? ' · the draft changed: Draft › Bring it in' : ''}{comp.clip_id ? ` · rendered at revision ${comp.rendered_revision}` : ''}</span>
      </TransportBar>
      <FinalLanes rate={final.rate} frames={n} />
    </div>
  )
}

/** Where the picture sits inside the image element (contain-fit, centred); `scale` is comp pixels per css pixel. */
function pictureRect(box: DOMRect, w: number, h: number) {
  const k = Math.min(box.width / Math.max(1, w), box.height / Math.max(1, h))
  const pw = w * k, ph = h * k
  return { left: box.left + (box.width - pw) / 2, top: box.top + (box.height - ph) / 2, width: pw, height: ph, scale: k > 0 ? 1 / k : 1 }
}

/** UX9 U3: the selected layer's masks drawn over the frame — the selected one brighter, its points draggable; the points tool's shape.
 *  Review K116: the masks sit in a group carrying the layer's transform at the playhead; an outline is picked by a wide invisible stroke
 *  only, so a press inside a mask reaches the frame and moves the layer (a filled mask over the figure blocked every move). */
function MaskOverlay({ w, h, xf, poly, scaleOf }: { w: number; h: number; xf: Xf; poly: [number, number][]; scaleOf: () => number }) {
  const masks = useComposition((s) => s.masks)
  const selectedMask = useComposition((s) => s.selectedMask)
  const view = useComposition((s) => s.maskView)
  const busy = useComposition((s) => s.busy)
  const tool = useComposition((s) => s.maskTool)
  const [vd, setVd] = useState<VertexDrag | null>(null)
  const k = scaleOf()
  const r = 4 * k                                                         // a handle 4 css px wide, in comp pixels
  const rl = r / Math.max(1e-3, xfScale(xf))                              // … in the layer's pixels (inside the group)
  const dl = (d: VertexDrag) => deltaToLayer(xf, [d.dx * k, d.dy * k])     // a drag in css pixels as the layer's
  const start = (e: ReactPointerEvent<SVGCircleElement>, uid: number, index: number) => {
    if (e.button !== 0 || busy) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    useComposition.getState().selectMask(uid)
    setVd({ uid, index, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 })
  }
  const move = (e: ReactPointerEvent<SVGCircleElement>) => { if (vd) setVd({ ...vd, dx: e.clientX - vd.x0, dy: e.clientY - vd.y0 }) }
  const end = (e: ReactPointerEvent<SVGCircleElement>) => {
    if (!vd) return
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* already released */ }
    const m = masks.find((x) => x.uid === vd.uid)
    const v = m?.vertices[vd.index]
    setVd(null)
    if (!m || !v || (Math.abs(vd.dx) < 2 && Math.abs(vd.dy) < 2)) return
    const [ddx, ddy] = dl(vd)
    void useComposition.getState().moveVertex(vd.uid, vd.index, [v[0] + ddx, v[1] + ddy])
  }
  const frameD = `M ${[[0, 0], [w, 0], [w, h], [0, h]].map((p) => toLayerPx(xf, p as [number, number]).join(' ')).join(' L ')} Z`   // the frame, in the layer's pixels
  return (
    <svg className={`mask-overlay ${view}`} viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" aria-label="masks" data-view={view}>
      <g transform={xfAttr(xf)} data-layer-xf>
      {masks.map((m) => {
        const sel = m.uid === selectedMask
        const verts = vd && vd.uid === m.uid ? m.vertices.map((p, i) => { if (i !== vd.index) return p; const [ddx, ddy] = dl(vd); return [p[0] + ddx, p[1] + ddy] as [number, number] }) : m.vertices
        const d = maskPathD({ ...m, vertices: verts })
        const fillD = view === 'fill' && m.inverted ? `${frameD} ${d}` : d                   // Fill: an inverted mask covers the frame but the shape
        return (
          <g key={m.uid} className={`mask${sel ? ' selected' : ''}${m.inverted ? ' inverted' : ''}`} data-mask={m.uid}>
            <path d={fillD} fillRule="evenodd" vectorEffect="non-scaling-stroke" />
            {tool === 'off' && <path className="hit" d={d} vectorEffect="non-scaling-stroke" onClick={() => useComposition.getState().selectMask(m.uid)}
              style={{ fill: 'none', stroke: 'transparent', strokeWidth: 10, pointerEvents: 'stroke', animation: 'none', cursor: 'pointer' }} />}
            {sel && verts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={rl} className="vertex" data-index={i}
              onPointerDown={(e) => start(e, m.uid, i)} onPointerMove={move} onPointerUp={end} onPointerCancel={() => setVd(null)} />)}
          </g>
        )
      })}
      </g>
      {poly.length > 0 && <g className="mask drawing">
        <path d={`M ${poly.map((p) => `${p[0]} ${p[1]}`).join(' L ')}`} vectorEffect="non-scaling-stroke" />
        {poly.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={i === 0 ? r * 1.5 : r} className={i === 0 ? 'vertex first' : 'vertex'} />)}
      </g>}
    </svg>
  )
}

/** AE2d → D121 (AW2): the layers as lanes of the one timeline — a bar per layer over the shot (drag to move, the ends to trim, Alt-drag to slip;
 *  in frames of the shot, written back in seconds), the selected layer's keys on its lane, a line's waveform on its bar, the playhead. */
export function FinalLanes({ rate, frames }: { rate: number; frames: number }) {
  const layers = useComposition((s) => s.layers)
  const selected = useComposition((s) => s.selected)
  const frame = useComposition((s) => s.frame)
  const keysOf = useComposition((s) => s.keysOf)
  const busy = useComposition((s) => s.busy)
  const audioOf = useComposition((s) => s.audioOf)
  const processingStale = useComposition((s) => s.processingStale)
  const processingOf = useComposition((s) => s.processingOf)
  const stale = new Set(layers.filter((l) => processingStale(l.id)).map((l) => l.id))
  const step = 1 / rate
  const duration = frames / rate
  const keyFrames = selected === null ? [] : [...new Set(Object.values(keysOf).flat().map((k) => Math.round(k.time * rate)))]
  const rows: TLRow[] = layers.map((l) => {
    const sel = selected === l.id
    const audio = audioOf(l.id)                                            // D118 (AE4b): a line's bar shows its waveform
    return { id: String(l.id), className: `lane${audio ? ' audio' : ''}`, selected: sel, data: { lane: String(l.id), ...(processingOf(l.id) ? { processing: 'true' } : {}) }, title: audio ? `${l.name} · ${audio.text}` : l.name,
      // review K116: a click on the lane (a key diamond, the bar) selects the layer — the toggle took the layer away from under its own keys;
      // the name still folds it, as its row in Layers does
      // PO0 (D204): the lane's head is the layer's row in the stack — its switches, its name (a processing layer's stale mark), its menu
      label: <><LaneSwitches l={l} /><span className="lane-name" title={sel ? 'Click to deselect' : `${l.name} — click to open it in the Inspector`} onClick={(e) => { e.stopPropagation(); useComposition.getState().select(sel ? null : l.id) }}>{l.name}</span>
        {stale.has(l.id) && <strong className="stale" title="A layer below changed since this processing layer was rendered: run it again (Passes)">stale</strong>}</>,
      onSelect: () => { if (!sel) useComposition.getState().select(l.id) },
      onMenu: (e) => { e.preventDefault(); e.stopPropagation(); useComposition.getState().select(l.id); showMenu(e, layerMenu(l)) },
      bars: [{ id: 'bar', from: Math.round(l.in * rate), to: Math.round(l.out * rate), drag: !busy, style: audio ? { backgroundImage: `url(${api.thumbUrl(audio.asset_id, 256)})` } : undefined,
        title: `${l.name}: ${l.in.toFixed(2)}–${l.out.toFixed(2)} s · drag to move, the ends to trim, Alt-drag to slip` }],
      keys: sel ? keyFrames.map((f) => ({ frame: f, title: `key at ${(f / rate).toFixed(2)} s` })) : [] }
  })
  const onBarDrag = (row: string, _bar: string, mode: BarDrag, delta: number) => {
    const l = layers.find((x) => String(x.id) === row)
    if (!l || busy) return
    const cp = useComposition.getState(), d = snapTime(delta / rate, rate)
    if (cp.selected !== l.id) cp.select(l.id)                              // the selected layer keeps its editor (its masks, its tool)
    if (mode === 'move') void cp.setTiming(l.id, { delta: d })
    else if (mode === 'in') void cp.setTiming(l.id, { in: Math.max(0, Math.min(l.out - step, l.in + d)) })
    else if (mode === 'out') void cp.setTiming(l.id, { out: Math.max(l.in + step, Math.min(duration, l.out + d)) })
    else void cp.slip(l.id, d)
  }
  return <TimelineView className="final-lanes" span={[0, frames]} fps={rate} frame={frame} onSeek={(f) => useComposition.getState().setFrame(Math.min(frames - 1, f))} rows={rows} onBarDrag={onBarDrag} />
}
