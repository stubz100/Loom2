// CV3 (D244, proto04_keys 06 §2): a figure's channels in the Curves view — its place, its turn and the picked joint's angles, each a band
// of the motion as Clay samples it, its keys as handles (drag: in time and in value), a smooth key's in and out handles (drag: how steeply
// the motion arrives and leaves — the key's tangent weights, shared by all its channels). Right-click a key: its way in, its tangents.
// S3c (D318): a figure with calm curves shows a joint by three values that say what they do (calm.ts), with how far it goes as two thin lines:
// pull a line to change it, right-click the row for the rest; a handle stops at them while the figure says so.
import { useEffect, useMemo, useState } from 'react'
import type { StageObject } from '../../api/types'
import type { StageDoc } from '../../api/types'
import { showMenu } from '../../frame/ContextMenu'
import { sep } from '../../frame/commands'
import { keyframesOf, objectSampler, sampleObject, type ObjectKey } from './anim'
import { barLabel, barOf, barRow, isOwn } from './motionBars'
import { plainly } from '../../frame/say'
import { askText } from '../../store/session'
import { isCalm, limitsOf, stopAt, type Range } from './calm'
import { channelsOf, keyChannel, keySays, readChannel, type Channel } from './figureChannels'
import { jointOfOld, jointWord, isJoint } from './jointNames'
import { isFinger, namedFigure } from './jointTurns'
import { WAYS } from './stageCommands'
import { st, useStage } from './stageStore'

const BAND = 56, PAD = 8, HANDLE_PX = 30
type Drag = { kind: 'key'; ch: Channel; from: number; frame: number; value: number } | { kind: 'tan'; ch: Channel; frame: number; side: 'in' | 'out'; py: number }
  | { kind: 'limit'; ch: Channel; side: 0 | 1; from: number; py: number; value: number }
const flows = (k: ObjectKey | undefined) => !!k && (k.ease === 'smooth' || k.ease === 'linear')

export function FigureCurves({ doc: open, span, frame, focus, w, gutter }: { doc: StageDoc; span: readonly [number, number]; frame: number; focus: string | null; w: number; gutter: number }) {
  const picked = useStage((s) => s.selectedJoint), bone = useStage((s) => s.selectedFinger), all = plainly()
  const joint = picked ?? (all && bone ? jointOfOld(bone) : null)                               // S2: a finger's joint has its curves too
  const doc = useMemo(() => (focus && joint && isFinger(joint) ? namedFigure(open, focus, st().namedOf?.(focus)) : open), [open, focus, joint])
  const o = focus ? doc.objects.find((x) => x.id === focus) : undefined
  // S4 (D315): with a motion picked that has keys of its own, its keys and its own way, by itself; else the figure's keys and the way it goes in the end
  const picked4 = useStage((s) => s.selectedBar), bar = o && picked4 ? barOf(doc, o.id, picked4) : null, mine = bar && isOwn(bar) ? bar : null
  const keys = useMemo(() => (!o ? [] : mine ? (mine.keys as unknown as ObjectKey[]).map((k) => ({ ...k, frame: k.frame + mine.start })) : (keyframesOf(doc).objects[o.id] ?? []).filter((k) => !k.correction)), [doc, o, mine])
  const [a, b] = span
  const bands = useMemo(() => {
    if (!o || !keys.length) return []
    const sample = mine ? (f: number) => sampleObject(o, keys, f) : objectSampler(doc, o.id)
    if (!sample) return []
    const n = Math.max(2, Math.min(400, b - a + 1)), frames = Array.from({ length: n }, (_, j) => a + ((b - a) * j) / (n - 1))
    const shown = frames.map((f) => sample(f))
    return channelsOf(o.kind === 'mannequin' ? joint : null, all, isCalm(o)).map(({ ch, label }) => {
      const own = keys.filter((k) => keySays(k, ch)), vals = shown.map((s) => readChannel(s, ch)), at = own.map((k) => keyChannel(k, ch))
      const lo0 = Math.min(...vals, ...at), hi0 = Math.max(...vals, ...at), pad = hi0 > lo0 ? (hi0 - lo0) * 0.12 : 1
      const [what, name, n3] = ch.split('.'), limit = what === 'calm' ? limitsOf(o, name)?.[Number(n3)] ?? null : null
      return { ch, label, keys: own, frames, vals, lo: lo0 - pad, hi: hi0 + pad, limit }
    })
  }, [doc, o, keys, joint, a, b, all, mine])
  return o && bands.length ? <>{all && o.kind === 'mannequin' && <CurvesHead o={o} of={mine ? barLabel(mine) : null} />}<Bands raw={o} row={mine ? barRow(o.id, mine.id) : null} bands={bands} span={span} frame={frame} w={w} gutter={gutter} /></> : null
}

/** S3c: how the figure goes from key to key, and whether a handle stops where the joint does. */
function CurvesHead({ o, of }: { o: StageObject; of: string | null }) {
  const calm = isCalm(o)                                                          // a tick lets go of the keyboard: a field that is in keeps every key, Undo's too
  return (
    <div className="curves-head">
      <b>{o.name}{of && ` · ${of}`}</b>
      <label title="Its joints go where their curves go, told as what they do: up and down, forward and back, twist. Off: the shortest turn from key to key. At its keys it stands the same either way; in between it may move a little differently."><input type="checkbox" checked={calm} onChange={(e) => { st().setCurves(o.id, { calm: e.target.checked }); e.target.blur() }} />Calm curves</label>
      {calm && <label title="A handle you pull stops where the joint does: the thin lines in its row. Pull a line to move it; right-click the row to type it. No key that is there is changed."><input type="checkbox" checked={o.curves!.stop} onChange={(e) => { st().setCurves(o.id, { stop: e.target.checked }); e.target.blur() }} />Stop at the limits</label>}
    </div>
  )
}

type BandData = { ch: Channel; label: string; keys: ObjectKey[]; frames: number[]; vals: number[]; lo: number; hi: number; /** S3c: how far this value goes */ limit: Range | null }
function Bands({ raw, row, bands, span, frame, w, gutter }: { raw: StageObject; /** S4: the motion these keys are in */ row: string | null; bands: BandData[]; span: readonly [number, number]; frame: number; w: number; gutter: number }) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const [a, b] = span, own = row ?? raw.id, keyed = row ?? `obj:${raw.id}`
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
    showMenu(e, [...WAYS.map((wy) => ({ label: wy.label, checked: k.ease === wy.ease, run: () => st().setKeyEase(keyed, k.frame, wy.ease) })), sep,
      { label: 'Flat tangents (ease in and out of it)', disabled: k.ease !== 'smooth', run: () => st().setKeyTangent(own, k.frame, 'both', 0) },
      { label: 'Reset the tangents', disabled: !k.tangents, run: () => st().setKeyTangent(own, k.frame, 'both', null) }, sep,
      { label: `Go to frame ${k.frame}`, run: () => { st().setPlaying(false); st().setFrame(k.frame) } },
      { label: 'Remove this key', danger: true, run: () => st().removeRowKey(keyed, k.frame) }])
  }
  /** S3c: a limit of this row: this value of the joint's three, the others as they are. */
  const limitTo = (band: BandData, r: Range | null) => {
    const [, joint, i] = band.ch.split('.'), three = limitsOf(raw, joint)
    if (three) st().setLimits(raw.id, joint, r && three.map((x, n) => (n === Number(i) ? r : x)))
  }
  const typeLimits = async (band: BandData) => {
    const [, joint] = band.ch.split('.'), was = band.limit!
    const said = await askText({ title: `How far ${raw.name}'s ${isJoint(joint) ? jointWord(joint) : joint} goes`, text: `${band.label.split(' · ').pop()}: from and to, in degrees`, initial: `${was[0]} to ${was[1]}` })
    const two = said?.match(/-?\d+(?:[.,]\d+)?/g)?.map((x) => Number(x.replace(',', '.')))
    if (two?.length === 2) limitTo(band, [Math.max(-360, Math.min(...two)), Math.min(360, Math.max(...two))])
  }
  const bandMenu = (e: React.MouseEvent, band: BandData) => {
    if (raw.kind !== 'mannequin' || !(band.limit || band.ch.startsWith('joint.'))) return
    e.preventDefault(); e.stopPropagation()
    const joint = band.ch.split('.')[1], calm = isCalm(raw)
    showMenu(e, [{ label: 'Calm curves', checked: calm, run: () => st().setCurves(raw.id, { calm: !calm }) },
      ...(calm ? [sep, { label: 'Stop at the limits', checked: raw.curves!.stop, run: () => st().setCurves(raw.id, { stop: !raw.curves!.stop }) }, { label: 'How far it goes…', run: () => void typeLimits(band) },
        { label: 'As far as usual', disabled: !raw.curves!.limits[joint], run: () => st().setLimits(raw.id, joint, null) }] : [])])
  }
  const bandIndex = (ch: Channel) => bands.findIndex((bb) => bb.ch === ch)
  const finish = () => {
    if (!drag) return
    if (drag.kind === 'key') st().editKeyChannel(own, drag.from, drag.frame, drag.ch, drag.value)
    else if (drag.kind === 'limit') { const band = bands[bandIndex(drag.ch)]; if (band?.limit && drag.value !== band.limit[drag.side]) limitTo(band, drag.side ? [Math.min(band.limit[0], drag.value), drag.value] : [drag.value, Math.max(band.limit[1], drag.value)]) }
    else {                                                                    // the weight that gives the dragged slope (the spline's own slope ×1)
      const i = bandIndex(drag.ch), band = bands[i], keys = band.keys, k = keys.find((kk) => kk.frame === drag.frame)
      if (k) {
        const v0 = keyChannel(k, drag.ch), dv = drag.side === 'out' ? vOf(band, drag.py, i) - v0 : v0 - vOf(band, drag.py, i)
        const base = slope(keys.map((kk) => (kk.frame === k.frame ? { ...kk, tangents: { in: kk.tangents?.in ?? 1, out: kk.tangents?.out ?? 1, [drag.side]: 1 } } : kk)), k.frame, drag.ch, drag.side)
        if (Math.abs(base) > 1e-6) st().setKeyTangent(own, k.frame, drag.side, (dv / framesPerHandle) / base)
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
      if (drag.kind === 'key') {
        const band = bands[i], v = vOf(band, e.clientY - r.top, i), was = band.keys.find((k) => k.frame === drag.from)
        setDrag({ ...drag, frame: fOf(e.clientX - r.left), value: band.limit && raw.curves?.stop && was ? stopAt(band.limit, keyChannel(was, band.ch), v) : v })
      } else if (drag.kind === 'limit') setDrag({ ...drag, value: Math.round(Math.max(-360, Math.min(360, drag.from + ((drag.py - (e.clientY - r.top)) / (BAND - 2 * PAD)) * (bands[i].hi - bands[i].lo)))) })
      else setDrag({ ...drag, py: e.clientY - r.top })
    }}>
      {bands.map((band, i) => (
        <g key={band.ch} data-band={band.ch} onContextMenu={(e) => bandMenu(e, band)}>
          <rect x={0} y={i * BAND} width={gutter + w} height={BAND} className="curves-band" />
          {band.limit && ([1, 0] as const).map((side) => {
            const live = drag?.kind === 'limit' && drag.ch === band.ch && drag.side === side, v = live ? drag.value : band.limit![side]
            const at = y(band, v, i), ly = Math.max(i * BAND + 3, Math.min((i + 1) * BAND - 3, at)), beyond = ly !== at, x1 = beyond ? gutter + w - 56 : gutter   // beyond what the row shows: no line, a short mark at its edge that says which way
            return (<g key={side} className={`curves-limit${beyond ? ' beyond' : ''}`} data-limit={side} data-value={v}
              onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); const svg = e.currentTarget.ownerSVGElement as SVGSVGElement; svg.setPointerCapture(e.pointerId); setDrag({ kind: 'limit', ch: band.ch, side, from: band.limit![side], py: e.clientY - svg.getBoundingClientRect().top, value: band.limit![side] }) }}>
              <line x1={x1} x2={gutter + w} y1={ly} y2={ly} /><line x1={x1} x2={gutter + w} y1={ly} y2={ly} className="grab" />
              <text x={gutter + w - 4} y={side ? ly + 10 : ly - 4} textAnchor="end">{beyond ? (side ? '↑ ' : '↓ ') : ''}{Math.round(v)}°</text>
              <title>{`how far it goes: ${Math.round(v)}° ${side ? 'at the most' : 'at the least'}${beyond ? ', beyond what this row shows' : ''} — drag it, or right-click to type it`}</title></g>)
          })}
          <text x={8} y={i * BAND + 22} className="curves-name">{band.limit ? band.label.split(' · ').slice(0, -1).join(' · ') : raw.name}</text>
          <text x={8} y={i * BAND + 38} className="curves-label">{band.limit ? band.label.split(' · ').pop() : band.label}</text>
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
