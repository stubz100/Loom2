// CV3 (D244, proto04_keys 06 §2): a figure's channels in the Curves view — its place, its turn and the picked joint's angles, each a band
// of the motion as Clay samples it, its keys as handles (drag: in time and in value), a smooth key's in and out handles (drag: how steeply
// the motion arrives and leaves — the key's tangent weights, shared by all its channels). Right-click a key: its way in, its tangents.
import { useEffect, useMemo, useState } from 'react'
import type { StageObject } from '../../api/types'
import type { StageDoc } from '../../api/types'
import { showMenu } from '../../frame/ContextMenu'
import { sep } from '../../frame/commands'
import { keyframesOf, objectSampler, sampleObject, type ObjectKey } from './anim'
import { plainly } from '../../frame/say'
import { channelsOf, keyChannel, keySays, readChannel, type Channel } from './figureChannels'
import { jointOfOld } from './jointNames'
import { isFinger, namedFigure } from './jointTurns'
import { WAYS } from './stageCommands'
import { st, useStage } from './stageStore'

const BAND = 56, PAD = 8, HANDLE_PX = 30
type Drag = { kind: 'key'; ch: Channel; from: number; frame: number; value: number } | { kind: 'tan'; ch: Channel; frame: number; side: 'in' | 'out'; py: number }
const flows = (k: ObjectKey | undefined) => !!k && (k.ease === 'smooth' || k.ease === 'linear')

export function FigureCurves({ doc: open, span, frame, focus, w, gutter }: { doc: StageDoc; span: readonly [number, number]; frame: number; focus: string | null; w: number; gutter: number }) {
  const picked = useStage((s) => s.selectedJoint), bone = useStage((s) => s.selectedFinger), all = plainly()
  const joint = picked ?? (all && bone ? jointOfOld(bone) : null)                               // S2: a finger's joint has its curves too
  const doc = useMemo(() => (focus && joint && isFinger(joint) ? namedFigure(open, focus, st().namedOf?.(focus)) : open), [open, focus, joint])
  const o = focus ? doc.objects.find((x) => x.id === focus) : undefined
  const keys = useMemo(() => (o ? (keyframesOf(doc).objects[o.id] ?? []).filter((k) => !k.correction) : []), [doc, o])
  const [a, b] = span
  const bands = useMemo(() => {
    if (!o || !keys.length) return []
    const sample = objectSampler(doc, o.id)
    if (!sample) return []
    const n = Math.max(2, Math.min(400, b - a + 1)), frames = Array.from({ length: n }, (_, j) => a + ((b - a) * j) / (n - 1))
    const shown = frames.map((f) => sample(f))
    return channelsOf(o.kind === 'mannequin' ? joint : null, all).map(({ ch, label }) => {
      const own = keys.filter((k) => keySays(k, ch)), vals = shown.map((s) => readChannel(s, ch)), at = own.map((k) => keyChannel(k, ch))
      const lo0 = Math.min(...vals, ...at), hi0 = Math.max(...vals, ...at), pad = hi0 > lo0 ? (hi0 - lo0) * 0.12 : 1
      return { ch, label, keys: own, frames, vals, lo: lo0 - pad, hi: hi0 + pad }
    })
  }, [doc, o, keys, joint, a, b, all])
  return o && bands.length ? <Bands raw={o} bands={bands} span={span} frame={frame} w={w} gutter={gutter} /> : null
}

type BandData = { ch: Channel; label: string; keys: ObjectKey[]; frames: number[]; vals: number[]; lo: number; hi: number }
function Bands({ raw, bands, span, frame, w, gutter }: { raw: StageObject; bands: BandData[]; span: readonly [number, number]; frame: number; w: number; gutter: number }) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const [a, b] = span
  const x = (f: number) => gutter + ((f - a) / Math.max(1, b - a)) * w
  const fOf = (px: number) => Math.round(Math.min(b, Math.max(a, a + ((px - gutter) / w) * (b - a))))
  const y = (band: { lo: number; hi: number }, v: number, i: number) => i * BAND + PAD + (1 - (v - band.lo) / (band.hi - band.lo)) * (BAND - 2 * PAD)
  const vOf = (band: { lo: number; hi: number }, py: number, i: number) => band.lo + (1 - (py - i * BAND - PAD) / (BAND - 2 * PAD)) * (band.hi - band.lo)
  const framesPerHandle = (HANDLE_PX * Math.max(1, b - a)) / Math.max(1, w)
  /** The slope (value per frame) of a channel on one side of a key, with the keys as given. */
  const slope = (ks: ObjectKey[], f: number, ch: Channel, side: 'in' | 'out') => {
    const v = (t: number) => readChannel(sampleObject(raw, ks, t), ch)
    return side === 'in' ? (v(f) - v(f - 0.5)) * 2 : (v(f + 0.5) - v(f)) * 2
  }
  const handles = (keys: ObjectKey[], k: ObjectKey, i: number) => {
    const n = keys[i + 1], p = keys[i - 1]
    return { in: k.ease === 'smooth' && !!p && flows(n), out: n?.ease === 'smooth' && !!p && flows(k) }
  }
  const keyMenu = (e: React.MouseEvent, k: ObjectKey) => {
    e.preventDefault(); e.stopPropagation()
    showMenu(e, [...WAYS.map((wy) => ({ label: wy.label, checked: k.ease === wy.ease, run: () => st().setKeyEase(`obj:${raw.id}`, k.frame, wy.ease) })), sep,
      { label: 'Flat tangents (ease in and out of it)', disabled: k.ease !== 'smooth', run: () => st().setKeyTangent(raw.id, k.frame, 'both', 0) },
      { label: 'Reset the tangents', disabled: !k.tangents, run: () => st().setKeyTangent(raw.id, k.frame, 'both', null) }, sep,
      { label: `Go to frame ${k.frame}`, run: () => { st().setPlaying(false); st().setFrame(k.frame) } },
      { label: 'Remove this key', danger: true, run: () => st().removeRowKey(`obj:${raw.id}`, k.frame) }])
  }
  const bandIndex = (ch: Channel) => bands.findIndex((bb) => bb.ch === ch)
  const finish = () => {
    if (!drag) return
    if (drag.kind === 'key') st().editKeyChannel(raw.id, drag.from, drag.frame, drag.ch, drag.value)
    else {                                                                    // the weight that gives the dragged slope (the spline's own slope ×1)
      const i = bandIndex(drag.ch), band = bands[i], keys = band.keys, k = keys.find((kk) => kk.frame === drag.frame)
      if (k) {
        const v0 = keyChannel(k, drag.ch), dv = drag.side === 'out' ? vOf(band, drag.py, i) - v0 : v0 - vOf(band, drag.py, i)
        const base = slope(keys.map((kk) => (kk.frame === k.frame ? { ...kk, tangents: { in: kk.tangents?.in ?? 1, out: kk.tangents?.out ?? 1, [drag.side]: 1 } } : kk)), k.frame, drag.ch, drag.side)
        if (Math.abs(base) > 1e-6) st().setKeyTangent(raw.id, k.frame, drag.side, (dv / framesPerHandle) / base)
      }
    }
    setDrag(null)
  }
  // the drag ends on the window's release or cancel (a press on the bands could start the browser's own drag and lose the svg's release)
  useEffect(() => {
    if (!drag) return
    window.addEventListener('pointerup', finish); window.addEventListener('pointercancel', finish)
    return () => { window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', finish) }
  })
  return (
    <svg width={gutter + w} height={bands.length * BAND} data-testid="figure-curves" data-drag={drag?.kind ?? ''} onPointerMove={(e) => {
      if (!drag) return
      const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(), i = bandIndex(drag.ch)
      if (drag.kind === 'key') setDrag({ ...drag, frame: fOf(e.clientX - r.left), value: vOf(bands[i], e.clientY - r.top, i) })
      else setDrag({ ...drag, py: e.clientY - r.top })
    }}>
      {bands.map((band, i) => (
        <g key={band.ch} data-band={band.ch}>
          <rect x={0} y={i * BAND} width={gutter + w} height={BAND} className="curves-band" />
          <text x={8} y={i * BAND + 22} className="curves-name">{raw.name}</text>
          <text x={8} y={i * BAND + 38} className="curves-label">{band.label}</text>
          <polyline className="curves-line" fill="none" points={band.frames.map((f, j) => `${x(f)},${y(band, band.vals[j], i)}`).join(' ')} />
          {band.keys.map((k, ki) => {
            const moving = drag?.kind === 'key' && drag.ch === band.ch && drag.from === k.frame
            const f = moving ? drag.frame : k.frame, v = moving ? drag.value : keyChannel(k, band.ch)
            const hs = handles(band.keys, k, ki)
            const tan = (side: 'in' | 'out') => {
              const live = drag?.kind === 'tan' && drag.ch === band.ch && drag.frame === k.frame && drag.side === side
              const hx = x(k.frame) + (side === 'out' ? HANDLE_PX : -HANDLE_PX)
              const hy = live ? drag.py : y(band, v + (side === 'out' ? 1 : -1) * slope(band.keys, k.frame, band.ch, side) * framesPerHandle, i)
              return (<g key={side}>
                <line x1={x(k.frame)} y1={y(band, v, i)} x2={hx} y2={hy} className="curves-tangent" />
                <rect x={hx - 4} y={hy - 4} width={8} height={8} className="curves-tangent-handle" data-tangent={`${k.frame}:${side}`}
                  onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); setDrag({ kind: 'tan', ch: band.ch, frame: k.frame, side, py: hy }) }}>
                  <title>{`how steeply the motion ${side === 'in' ? 'arrives at' : 'leaves'} the key at frame ${k.frame} (×${(k.tangents?.[side] ?? 1).toFixed(2)}) — drag up or down; it shapes every channel of the key`}</title></rect>
              </g>)
            }
            return (<g key={k.frame}>
              {!moving && hs.in && tan('in')}{!moving && hs.out && tan('out')}
              <circle cx={x(f)} cy={y(band, v, i)} r={6} className={`curves-key${k.ease === 'hold' ? ' hold' : ''}${k.ease === 'smooth' ? ' smooth' : ''}`} data-key={k.frame}
                onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); setDrag({ kind: 'key', ch: band.ch, from: k.frame, frame: k.frame, value: keyChannel(k, band.ch) }) }}
                onContextMenu={(e) => keyMenu(e, k)}>
                <title>{`${raw.name} · ${band.label} at frame ${k.frame}: ${keyChannel(k, band.ch).toFixed(2)} (${WAYS.find((wy) => wy.ease === k.ease)?.label.toLowerCase()}) — drag: move it in time and value; right-click: its way in, its tangents, remove it`}</title></circle>
            </g>)
          })}
        </g>
      ))}
      <line x1={x(frame)} x2={x(frame)} y1={0} y2={bands.length * BAND} className="curves-playhead" />
    </svg>
  )
}
