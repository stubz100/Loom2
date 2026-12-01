// K5b (proto03 15, D212): the sketch layer's pure parts — the strokes as the scene keeps them (layers, keys, strokes in world space), the
// mouse's points simplified, the key that holds at a frame (Grease Pencil's rule), the edits as new layer lists (the store applies them as one
// undo step each), the drawing plane, and the distance from the pointer to a stroke drawn on the screen (the eraser). The engine draws and
// projects with them (engine.ts); the maths is tested here (sketch.test.ts).

export interface SketchStroke { points: number[][]; width: number; colour: string }
export interface SketchKey { frame: number; strokes: SketchStroke[] }
export interface SketchLayer { id: string; name: string; colour: string; shown: boolean; keys: SketchKey[] }
export type Pt = [number, number]

export const SKETCH_WIDTH = 3                                          // px at the pass's size (E81's sketches)
export const SKETCH_COLOUR = '#e8a33d'                               // the viewport's: legible on its dark grey; the pass draws every stroke black on white (K5d)

/** The mouse's points thinned (Ramer–Douglas–Peucker, `eps` px): the line it drew, without its jitter of a pixel or two. */
export function simplify(pts: Pt[], eps = 1.5): Pt[] {
  if (pts.length < 3) return pts.slice()
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let far = -1, at = -1
    for (let i = a + 1; i < b; i++) {
      const d = distToSegment(pts[i], pts[a], pts[b])
      if (d > far) { far = d; at = i }
    }
    if (far > eps) { keep[at] = 1; stack.push([a, at], [at, b]) }
  }
  return pts.filter((_, i) => keep[i])
}

/** The distance from a point to a segment (screen px). */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/** The distance from a point to a polyline (screen px); Infinity for none. */
export function distToLine(p: Pt, line: Pt[]): number {
  if (line.length === 1) return Math.hypot(p[0] - line[0][0], p[1] - line[0][1])
  let d = Infinity
  for (let i = 1; i < line.length; i++) d = Math.min(d, distToSegment(p, line[i - 1], line[i]))
  return d
}

/** The key that holds at `frame`: the layer's last key at or before it; none before its first key (Grease Pencil's rule). */
export function keyAt(layer: SketchLayer, frame: number): SketchKey | null {
  let k: SketchKey | null = null
  for (const x of layer.keys) { if (x.frame <= frame) k = x; else break }
  return k
}

/** What shows at `frame`: each shown layer's holding key (a layer with none shows nothing). */
export function drawingAt(layers: readonly SketchLayer[], frame: number): { layer: SketchLayer; key: SketchKey }[] {
  const out: { layer: SketchLayer; key: SketchKey }[] = []
  for (const l of layers) { if (!l.shown) continue; const k = keyAt(l, frame); if (k) out.push({ layer: l, key: k }) }
  return out
}

const sorted = (keys: SketchKey[]): SketchKey[] => [...keys].sort((a, b) => a.frame - b.frame)

/** A new layer's id: `sk1`, `sk2` … the first free. */
export function newLayerId(layers: readonly SketchLayer[]): string {
  const taken = new Set(layers.map((l) => l.id))
  let n = 1
  while (taken.has(`sk${n}`)) n++
  return `sk${n}`
}

/** A layer added on top (its name the next "Sketch n"). */
export function withLayer(layers: readonly SketchLayer[], name?: string): SketchLayer[] {
  const id = newLayerId(layers)
  return [...layers, { id, name: name || (layers.length ? `Sketch ${layers.length + 1}` : 'Sketch'), colour: SKETCH_COLOUR, shown: true, keys: [] }]
}

/** A stroke drawn at `frame` on a layer: into the key that holds there; with none (no key yet, or the playhead before the first) a key at
 *  `frame` made for it. */
export function withStroke(layers: readonly SketchLayer[], layerId: string, frame: number, stroke: SketchStroke): SketchLayer[] {
  return layers.map((l) => {
    if (l.id !== layerId) return l
    const k = keyAt(l, frame)
    if (!k) return { ...l, keys: sorted([...l.keys, { frame, strokes: [stroke] }]) }
    return { ...l, keys: l.keys.map((x) => (x === k ? { ...x, strokes: [...x.strokes, stroke] } : x)) }
  })
}

/** Strokes taken out of a layer's key (their indexes in it). */
export function withoutStrokes(layers: readonly SketchLayer[], layerId: string, keyFrame: number, indexes: readonly number[]): SketchLayer[] {
  const gone = new Set(indexes)
  return layers.map((l) => (l.id !== layerId ? l : { ...l, keys: l.keys.map((k) => (k.frame !== keyFrame ? k : { ...k, strokes: k.strokes.filter((_, i) => !gone.has(i)) })) }))
}

/** A layer's name, colour or shown changed. */
export function layerPatched(layers: readonly SketchLayer[], id: string, patch: Partial<Pick<SketchLayer, 'name' | 'colour' | 'shown'>>): SketchLayer[] {
  return layers.map((l) => (l.id === id ? { ...l, ...patch } : l))
}

export function withoutLayer(layers: readonly SketchLayer[], id: string): SketchLayer[] { return layers.filter((l) => l.id !== id) }

/** The point where a ray (origin `o`, direction `d`) meets the plane through `p` with normal `n`; null when they are parallel or it is behind. */
export function onPlane(o: number[], d: number[], p: number[], n: number[]): number[] | null {
  const den = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]
  if (Math.abs(den) < 1e-9) return null
  const t = ((p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1] + (p[2] - o[2]) * n[2]) / den
  if (t <= 0) return null
  return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]
}

/** A stroke's points rounded to the millimetre (what the record keeps). */
export const rounded = (pts: number[][]): number[][] => pts.map((p) => p.map((v) => Math.round(v * 1000) / 1000))

/** K5c: a key at `frame` — a copy of the drawing that holds there (`copy`), else blank; none when the layer has one at that frame already. */
export function withKeyHere(layers: readonly SketchLayer[], layerId: string, frame: number, copy: boolean): SketchLayer[] {
  return layers.map((l) => {
    if (l.id !== layerId || l.keys.some((k) => k.frame === frame)) return l
    const from = copy ? keyAt(l, frame) : null
    const strokes = from ? from.strokes.map((st) => ({ ...st, points: st.points.map((p) => [...p]) })) : []
    return { ...l, keys: sorted([...l.keys, { frame, strokes }]) }
  })
}

/** K5c: a layer's key taken away (the one before it holds on). */
export function withoutKeyAt(layers: readonly SketchLayer[], layerId: string, frame: number): SketchLayer[] {
  return layers.map((l) => (l.id !== layerId ? l : { ...l, keys: l.keys.filter((k) => k.frame !== frame) }))
}

/** K5c: a layer's key moved to another frame (refused onto a frame that has one: the layer keeps one key per frame). */
export function withKeyMoved(layers: readonly SketchLayer[], layerId: string, from: number, to: number): SketchLayer[] {
  return layers.map((l) => {
    if (l.id !== layerId || to < 0 || from === to || l.keys.some((k) => k.frame === to) || !l.keys.some((k) => k.frame === from)) return l
    return { ...l, keys: sorted(l.keys.map((k) => (k.frame === from ? { ...k, frame: to } : k))) }
  })
}

/** K5d: whether the scene has a stroke to show on any frame (a shown layer with a key that holds one) — the plate's sketch pass is rendered then. */
export function hasStrokes(layers: readonly SketchLayer[] | null | undefined): boolean {
  return (layers ?? []).some((l) => l.shown && l.keys.some((k) => k.strokes.length > 0))
}

