// A filter belongs to the canvas that drew it, the adjustment's numbers to the picture (found by T4, 2026-12-29: a picture with an adjustment
// layer, left and come back to, could not be shown).
import { expect, test, vi } from 'vitest'
import { extensions, type Filter } from 'pixi.js'
import { ensureAdjustment } from './adjustFilters'
import type { Node } from './editorStore'

const layer = (id: string, brightness: number) => ({ id, kind: 'adjustment', type: 'brightness_contrast', params: { brightness, contrast: 0 }, blend: 'normal' }) as unknown as Node
const hue = (id: string, h: number) => ({ id, kind: 'adjustment', type: 'hue_saturation', params: { hue: h, saturation: 0, lightness: 0 }, blend: 'normal' }) as unknown as Node
const uniforms = (f: Filter) => f.resources.adjUniforms as { uniforms: { uP0: Float32Array }; update: () => void }

/** What a canvas does the first time it draws the layer: the class registered under the layer's blend mode, made. */
function registered(make: () => string): new () => Filter {
  const add = vi.spyOn(extensions, 'add')
  make()
  const ext = add.mock.calls.at(-1)![0] as unknown as { ref: new () => Filter }
  add.mockRestore()
  return ext.ref
}

test('the canvas gone, its filter is forgotten; the next canvas gets one with the numbers of now', () => {
  const Made = registered(() => ensureAdjustment(hue('h1', 40)))
  const first = new Made()
  expect(uniforms(first).uniforms.uP0[0]).toBe(40)
  first.destroy()
  expect(() => ensureAdjustment(hue('h1', 90))).not.toThrow()
  const second = new Made()
  expect(uniforms(second).uniforms.uP0[0]).toBe(90)
  const told = vi.spyOn(uniforms(second), 'update')
  ensureAdjustment(hue('h1', 120))
  expect(told).toHaveBeenCalledTimes(1)
  expect(uniforms(second).uniforms.uP0[0]).toBe(120)
})

test('two canvases at once: the one that goes, first or last made, leaves the other one following', () => {
  for (const goes of [0, 1]) {
    const Made = registered(() => ensureAdjustment(layer(`b${goes}`, 10)))
    const both = [new Made(), new Made()]
    both[goes].destroy()
    const told = vi.spyOn(uniforms(both[1 - goes]), 'update')
    ensureAdjustment(layer(`b${goes}`, 30))
    expect(told).toHaveBeenCalledTimes(1)
  }
})
