// K7c (proto03 17 §2.3, 03 §10): Curves — the timeline's second view: one band per keyed property, its value over the scene's frames
// drawn (a number as its curve between its declared range, a colour as its blend, a yes/no as its steps), its keys as handles. A drag
// moves a key in time and (a number) in value — one undo step on release; a key's right-click picks its ease or removes it.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { StageDoc } from '../../api/types'
import { showMenu } from '../../frame/ContextMenu'
import { sep } from '../../frame/commands'
import { keyable, propKeysOf, valueAt, type PropEase, type PropKey } from './propKeys'
import { st } from './stageStore'
import { FigureCurves } from './FigureCurves'
import { keyframesOf } from './anim'

const BAND = 56, PAD = 8

interface Band { id: string; path: string; name: string; label: string; kind: 'number' | 'colour' | 'bool'; keys: PropKey[]; lo: number; hi: number; min: number; max: number }

/** `gutter` and `right`: the label column and what stays free at the right, in pixels — so the curves stand under the frames of a timeline above them. */
export function CurvesView({ doc, span, frame, focus, gutter = 150, right }: { doc: StageDoc; span: readonly [number, number]; frame: number; focus: string | null; gutter?: number; right?: number }) {
  const host = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(800)
  const [drag, setDrag] = useState<{ band: string; from: number; frame: number; value?: number } | null>(null)
  useEffect(() => {
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.max(200, right === undefined ? el.clientWidth - gutter : el.offsetWidth - gutter - right)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [gutter, right])
  const bands = useMemo<Band[]>(() => {
    const out: Band[] = []
    for (const [id, ps] of Object.entries(propKeysOf(doc))) {
      const o = doc.objects.find((x) => x.id === id)
      for (const [path, keys] of Object.entries(ps)) {
        const k = keyable(path)
        if (!o || !k || !keys.length) continue
        const nums = keys.map((x) => Number(x.value))
        const [a0, b0] = k.kind === 'number' ? [Math.min(...nums), Math.max(...nums)] : [0, 1]
        const pad = b0 > a0 ? (b0 - a0) * 0.1 : 1                                                  // the band fits its own keys (a declared 0–20 flattened 1 → 6)
        const min = k.min ?? -Infinity, max = k.max ?? Infinity
        out.push({ id, path, name: o.name, label: k.label, kind: k.kind, keys, lo: Math.max(min, a0 - pad), hi: Math.min(max, b0 + pad), min, max })
      }
    }
    return out
  }, [doc])
  const [a, b] = span
  const x = (f: number) => gutter + ((f - a) / Math.max(1, b - a)) * w
  const fOf = (px: number) => Math.round(Math.min(b, Math.max(a, a + ((px - gutter) / w) * (b - a))))
  const y = (band: Band, v: number, i: number) => i * BAND + PAD + (1 - (v - band.lo) / (band.hi - band.lo)) * (BAND - 2 * PAD)
  const vOf = (band: Band, py: number, i: number) => band.lo + (1 - (py - i * BAND - PAD) / (BAND - 2 * PAD)) * (band.hi - band.lo)
  const keyMenu = (e: React.MouseEvent, band: Band, key: PropKey) => {
    e.preventDefault(); e.stopPropagation()
    showMenu(e, [{ label: `Go to frame ${key.frame}`, run: () => st().setFrame(key.frame) },
      ...(band.kind === 'bool' ? [] : [sep, ...(['linear', 'ease', 'hold'] as PropEase[]).map((ease) => ({ label: ease === 'hold' ? 'Hold until this key' : ease === 'ease' ? 'Ease into this key' : 'Straight into this key',
        checked: key.ease === ease, run: () => st().setPropEase(band.id, band.path, key.frame, ease) }))]),
      sep, { label: 'Remove this key', danger: true, run: () => st().removeRowKey(`prp:${band.id}|${band.path}`, key.frame) }])
  }
  const figureKeyed = !!focus && (keyframesOf(doc).objects[focus] ?? []).some((k) => !k.correction)   // CV3 (D244): the selection's own channels first
  if (!bands.length && !figureKeyed) return <div className="curves-empty w-empty" data-testid="curves" ref={host}>Nothing keyed to show — key the selection, or a property's ◇ in the Inspector</div>
  return (
    <div className="curves" ref={host} data-testid="curves" onPointerDown={(e) => e.stopPropagation()}>
      {figureKeyed && <FigureCurves doc={doc} span={span} frame={frame} focus={focus} w={w} gutter={gutter} />}
      {bands.length > 0 && <svg width={gutter + w} height={bands.length * BAND} onPointerMove={(e) => {
        if (!drag) return
        const i = bands.findIndex((bb) => `${bb.id}|${bb.path}` === drag.band), band = bands[i]
        const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
        setDrag({ ...drag, frame: fOf(e.clientX - r.left), ...(band.kind === 'number' ? { value: Math.round(Math.min(band.max, Math.max(band.min, vOf(band, e.clientY - r.top, i))) * 100) / 100 } : {}) })
      }} onPointerUp={() => {
        if (!drag) return
        const [id, path] = drag.band.split('|')
        st().movePropKey(id, path, drag.from, drag.frame, drag.value)
        setDrag(null)
      }}>
        {bands.map((band, i) => {
          const key = `${band.id}|${band.path}`
          const keys = drag?.band === key ? band.keys.map((k) => (k.frame === drag.from ? { ...k, frame: drag.frame, value: drag.value ?? k.value } : k)).sort((p, q) => p.frame - q.frame) : band.keys
          const frames = Array.from({ length: Math.max(2, Math.min(400, b - a + 1)) }, (_, j) => a + ((b - a) * j) / Math.max(1, Math.min(399, b - a)))
          return (
            <g key={key} data-band={key} className={focus === band.id ? 'focus' : ''}>
              <rect x={0} y={i * BAND} width={gutter + w} height={BAND} className="curves-band" />
              <text x={8} y={i * BAND + 22} className="curves-name">{band.name}</text>
              <text x={8} y={i * BAND + 38} className="curves-label">{band.label}</text>
              {band.kind === 'number' && <polyline className="curves-line" fill="none" points={frames.map((f) => `${x(f)},${y(band, Number(valueAt(keys, f, 'number')), i)}`).join(' ')} />}
              {band.kind === 'bool' && <polyline className="curves-line" fill="none" points={frames.map((f) => `${x(f)},${y(band, valueAt(keys, f, 'bool') ? 1 : 0, i)}`).join(' ')} />}
              {band.kind === 'colour' && <><defs><linearGradient id={`g-${i}`} x1="0" x2="1">{frames.filter((_, j) => j % 8 === 0).map((f) => <stop key={f} offset={(f - a) / Math.max(1, b - a)} stopColor={String(valueAt(keys, f, 'colour'))} />)}</linearGradient></defs>
                <rect x={gutter} y={i * BAND + 18} width={w} height={20} fill={`url(#g-${i})`} /></>}
              {keys.map((k) => {
                const cy = band.kind === 'number' ? y(band, Number(k.value), i) : band.kind === 'bool' ? y(band, k.value ? 1 : 0, i) : i * BAND + 28
                return <circle key={k.frame} cx={x(k.frame)} cy={cy} r={6} className={`curves-key${k.ease === 'hold' ? ' hold' : ''}`} data-key={k.frame}
                  onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); setDrag({ band: key, from: k.frame, frame: k.frame }) }}
                  onContextMenu={(e) => keyMenu(e, band, k)}>
                  <title>{`${band.name} · ${band.label} at frame ${k.frame}: ${String(k.value)} (${k.ease}) — drag: move it${band.kind === 'number' ? ' in time and value' : ''}; right-click: its ease, remove it`}</title></circle>
              })}
            </g>
          )
        })}
        <line x1={x(frame)} x2={x(frame)} y1={0} y2={bands.length * BAND} className="curves-playhead" />
      </svg>}
    </div>
  )
}
