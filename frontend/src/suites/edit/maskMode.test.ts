// D294: what a mask in hand means — on the store with canvas-less pixels: the brush starts with the grey that lays the colour, every mask keeps
// its own pair, the tool comes back, Delete starts the quick mask again and never touches the layer, a selection goes into the mask made of it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import { useSession } from '../../store/session'

vi.mock('./layerPixels', async (importOriginal) => {
  const real = await importOriginal<typeof import('./layerPixels')>()
  /** Pixels as one RGBA array; the few 2D verbs masks use. fillRect fills all of it, which is all the store asks of it here. */
  class FakePixels {
    width: number; height: number; dirty = false; version = 1; data: Uint8ClampedArray; before: Uint8ClampedArray | null = null
    readonly canvas = {} as HTMLCanvasElement
    readonly ctx: CanvasRenderingContext2D
    constructor(width: number, height: number) {
      this.width = width; this.height = height; this.data = new Uint8ClampedArray(width * height * 4)
      const self = this, ctx = { fillStyle: '#000000', globalCompositeOperation: 'source-over', globalAlpha: 1, save: () => undefined, restore: () => undefined, drawImage: () => undefined, clearRect: () => self.data.fill(0),   // eslint-disable-line @typescript-eslint/no-this-alias
        fillRect: () => { const v = ctx.fillStyle === '#ffffff' || /255/.test(ctx.fillStyle) ? 255 : 0; for (let i = 0; i < self.data.length; i += 4) { self.data[i] = self.data[i + 1] = self.data[i + 2] = v; self.data[i + 3] = 255 } },
        getImageData: () => ({ data: self.data.slice(), width, height }), createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
        putImageData: (img: { data: Uint8ClampedArray }) => { self.data.set(img.data) } }
      this.ctx = ctx as unknown as CanvasRenderingContext2D
    }
    refresh() { this.version++ }
    beginStroke() { this.before = this.data.slice() }
    touch() { /* the whole canvas is one tile here */ }
    endStroke() { return [{ x: 0, y: 0, data: { data: this.before!, width: this.width, height: this.height } }] }
    restore(t: { data: { data: Uint8ClampedArray } }[]) { const now = this.data.slice(); if (t[0]) this.data.set(t[0].data.data); return [{ x: 0, y: 0, data: { data: now, width: this.width, height: this.height } }] }
    destroy() { /* nothing on the GPU */ }
  }
  return { ...real, LayerPixels: FakePixels, selectionAlphaCanvas: () => ({ width: 8, height: 8, getContext: () => ({ fillRect: () => undefined }) }) }
})

import { LayerPixels } from './layerPixels'
import { MASK_TINT, layerPair, pairFor, quickPair, strokeValue, tintMatrix } from './maskMode'
import { selectionValues, writeSelection } from './selectionOps'
import { useEditor, type DocumentStack } from './editorStore'

const ed = () => useEditor.getState()
const layer = (id: string) => ({ kind: 'raster', id, name: id, opacity: 1, blend: 'normal', visible: true, locked: false, clip: false, mask: null, x: 0, y: 0, w: 8, h: 8 })
const stack = (): DocumentStack => ({ schema_version: 1, id: 'doc_1', name: 'Doc', w: 8, h: 8, background: 'transparent', revision: 1, source_asset_id: null, meta: {}, layers: [layer('a'), layer('b')] } as unknown as DocumentStack)
const mask = (id = 'a') => ed().doc!.layers.find((l) => l.id === id)!.mask
const half = () => { const v = new Uint8Array(64); v.fill(255, 0, 32); return v }
const colours = () => [ed().brush.color, ed().brush.background]

describe('the rules (maskMode)', () => {
  const at = (m: number[], v: number) => { const x = v / 255; return m[15] * x + m[16] * x + m[17] * x + m[18] + m[19] }
  it('the colour lies where it says it marks, as strong as asked, and nowhere else', () => {
    const t = { ...MASK_TINT, strength: 0.4 }
    expect([at(tintMatrix('quick', t), 255), at(tintMatrix('quick', t), 0)]).toEqual([0.4, 0])
    expect([at(tintMatrix('quick', { ...t, quick: 'unselected' }), 255), at(tintMatrix('quick', { ...t, quick: 'unselected' }), 0)]).toEqual([0, 0.4])
    expect([at(tintMatrix('layer', t), 255), at(tintMatrix('layer', t), 0)]).toEqual([0, 0.4])
    expect(tintMatrix('layer', t)[19]).toBe(0)                                                             // beside the picture there is no colour
    expect([4, 9, 14].map((i) => Math.round(tintMatrix('layer', { ...t, colour: '#10a0ff' })[i] * 255))).toEqual([16, 160, 255])
  })
  it('the first stroke lays the colour; the eraser does the opposite of the brush and the bar says so', () => {
    expect(quickPair(MASK_TINT).color).toBe('#ffffff'); expect(quickPair({ ...MASK_TINT, quick: 'unselected' }).color).toBe('#000000')
    expect(layerPair(255).color).toBe('#000000'); expect(layerPair(0).color).toBe('#ffffff')
    for (const tool of ['brush', 'eraser', 'fill']) for (const white of [true, false]) expect(strokeValue(tool, pairFor(tool, white))).toBe(white ? 255 : 0)
  })
})

describe('masks in the editor', () => {
  beforeEach(() => {
    vi.stubGlobal('ImageData', class { data: Uint8ClampedArray; width: number; height: number; constructor(w: number, h: number) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4) } })   // jsdom has none
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })))
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    useSession.setState({ toasts: [] })
    useEditor.setState({ quickMask: false, editingMask: false, doc: null })
    useEditor.setState({ doc: stack(), pixels: new Map([['a', new LayerPixels(8, 8)], ['b', new LayerPixels(8, 8)]]), masks: new Map(), selection: null, history: [], future: [], revision: 0, activeId: 'a', selectedIds: ['a'],
      tool: 'marquee', overlay: true, maskTint: MASK_TINT, pairs: {}, transform: null })
    ed().setBrush({ color: '#f0a63a', background: '#111111' })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('the quick mask takes the brush, shows its colour, and gives the tool and the colours back', () => {
    ed().setView({ overlay: false })
    ed().setView({ quickMask: true })
    expect([ed().tool, ed().overlay, ...colours()]).toEqual(['brush', true, '#ffffff', '#000000'])
    ed().setView({ quickMask: false })
    expect([ed().tool, ...colours()]).toEqual(['marquee', '#f0a63a', '#111111'])
    ed().setTool('eraser'); ed().setView({ quickMask: true }); expect(ed().tool).toBe('eraser')
    ed().setTool('lasso'); ed().setView({ quickMask: false }); expect(ed().tool).toBe('lasso')          // a tool picked meanwhile stays
  })

  it('opened with nothing selected it starts without colour, whichever part the colour marks', () => {
    ed().setView({ quickMask: true })
    expect([...new Set(selectionValues(ed().ensureSelection()))]).toEqual([0])
    ed().setView({ quickMask: false }); expect(ed().selection).toBeNull()
    ed().setView({ maskTint: { ...MASK_TINT, quick: 'unselected' }, quickMask: true })
    expect(ed().brush.color).toBe('#000000')
    expect([...new Set(selectionValues(ed().ensureSelection()))]).toEqual([255])
    ed().setView({ quickMask: false }); expect(ed().selection).toBeNull()                                  // everything selected is no selection
  })

  it('leaving with nothing in it is an undo step that goes back into it', () => {
    ed().setView({ quickMask: true }); ed().ensureSelection(); ed().setView({ quickMask: false })
    expect(ed().history.at(-1)?.quick).toBe(true)
    ed().undo(); expect([ed().quickMask, !!ed().selection]).toEqual([true, true])
    ed().redo(); expect([ed().quickMask, ed().selection]).toEqual([false, null])
  })

  it('Delete starts the quick mask again and leaves the layer alone; undo brings the mask back, still in hand', () => {
    ed().applySelectionShape(half(), 'replace', 'test')
    const px = ed().pixels.get('a')!; px.ctx.fillStyle = '#ffffff'; px.ctx.fillRect(0, 0, 8, 8)
    ed().setView({ quickMask: true }); ed().clearSelected()
    expect([ed().quickMask, ed().selection]).toEqual([true, null])
    expect(selectionValues(px as never).every((v) => v === 255)).toBe(true)
    ed().undo(); expect(ed().quickMask).toBe(true); expect(selectionValues(ed().selection!)).toEqual(half())
  })

  it('invert turns the quick mask round, also from nothing and also to nothing', () => {
    ed().setView({ quickMask: true }); ed().invertMask('')
    expect(selectionValues(ed().selection!).every((v) => v === 255)).toBe(true)
    ed().invertMask(''); expect([ed().quickMask, ed().selection]).toEqual([true, null])
    ed().setView({ maskTint: { ...MASK_TINT, quick: 'unselected' } }); ed().invertMask('')                // starts full, so nothing is selected now — and that is kept
    expect(selectionValues(ed().selection!).every((v) => v === 0)).toBe(true)
  })

  it('every mask keeps its own colours; a new one starts with what it can still do', () => {
    ed().addMask('a', 'reveal'); expect([ed().tool, ...colours()]).toEqual(['brush', '#000000', '#ffffff'])
    ed().setBrush({ color: '#808080' })
    ed().setView({ quickMask: true }); expect(ed().brush.color).toBe('#ffffff'); ed().setView({ quickMask: false })
    expect(ed().brush.color).toBe('#808080')
    ed().addMask('b', 'hide'); expect(ed().brush.color).toBe('#ffffff')
    ed().setActive('a', true); expect(ed().brush.color).toBe('#808080')
    ed().setActive('a', false); expect(colours()).toEqual(['#f0a63a', '#111111'])
    ed().removeMask('a'); ed().addMask('a', 'reveal'); expect(ed().brush.color).toBe('#000000')
  })

  it('a mask made of a selection takes the selection with it, one undo step; so does the quick mask', () => {
    ed().applySelectionShape(half(), 'replace', 'test'); const n = ed().history.length
    ed().setView({ quickMask: true }); ed().addMask('a', 'revealSelection')
    expect([ed().quickMask, ed().selection, ed().editingMask, ed().tool, ed().history.length]).toEqual([false, null, true, 'brush', n + 1])
    ed().undo(); expect(mask()).toBeNull(); expect(selectionValues(ed().selection!)).toEqual(half())
    ed().redo(); expect([!!mask(), ed().selection]).toEqual([true, null])
  })

  it('invert mask turns the greys and what lies outside them, or only the selected part', () => {
    ed().addMask('a', 'reveal'); ed().invertMask('a')
    const v = () => [...new Set(selectionValues(ed().masks.get('a')!))]
    expect([v(), mask()!.default]).toEqual([[0], 0])
    ed().undo(); expect([v(), mask()!.default]).toEqual([[255], 255])
    writeSelection(ed().ensureSelection(), half()); ed().invertMask('a')
    expect(selectionValues(ed().masks.get('a')!)).toEqual(half().map((x) => 255 - x)); expect(mask()!.default).toBe(255)
  })
})
