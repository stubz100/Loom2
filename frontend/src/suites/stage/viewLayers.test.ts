// K7a (proto03 17): view layers — Main and the others, the viewport's eye, the edits, and the final's plan (each layer its objects alone).
import { describe, expect, it } from 'vitest'
import type { StageDoc } from '../../api/types'
import { planFinal } from './finalShot'
import { inMain, newViewLayerId, objectsOf, shownInViewport, viewLayerPatched, viewLayersOf, withObjectIn, withoutViewLayer, withViewLayer } from './viewLayers'

const o = (id: string, kind: string, extra: Record<string, unknown> = {}) => ({ id, kind, name: id, visible: true, view_layer: null, profile_id: null, version: null, ...extra })
const doc = (objects: unknown[], view_layers: unknown[] = []) => ({ id: 'stg_1', objects, view_layers, cameras: [], range: { start: 0, end: 24 } }) as unknown as StageDoc

describe('view layers (K7a)', () => {
  it('puts objects in a layer, out of Main, and back when the layer goes', () => {
    let d = doc([o('room', 'set'), o('nora', 'mannequin'), o('crate', 'prop')])
    const made = withViewLayer(d, ' Crowd ', ['crate'])
    d = made.doc
    expect(made.id).toBe('vl1')
    expect(viewLayersOf(d)).toEqual([{ id: 'vl1', name: 'Crowd', shown: true }])
    expect(objectsOf(d, 'vl1').map((x) => x.id)).toEqual(['crate'])
    expect(d.objects.map((x) => inMain(x, d))).toEqual([true, true, false])
    expect(newViewLayerId(withViewLayer(d, 'B').doc)).toBe('vl3')
    d = withObjectIn(d, 'nora', 'vl1')
    expect(objectsOf(d, 'vl1').length).toBe(2)
    const gone = withoutViewLayer(d, 'vl1')
    expect(viewLayersOf(gone)).toEqual([])
    expect(gone.objects.every((x) => inMain(x, gone))).toBe(true)                    // back to Main in the same edit
  })

  it("hides a layer in the viewport only, and plans it as a final's layer of its own", () => {
    let d = withViewLayer(doc([o('room', 'set'), o('nora', 'mannequin'), o('crate', 'prop'), o('sun', 'light'), o('ghost', 'prop', { visible: false })]), 'Crowd', ['crate', 'sun', 'ghost']).doc
    d = viewLayerPatched(d, 'vl1', { shown: false })
    expect(shownInViewport(d).objects.find((x) => x.id === 'crate')!.visible).toBe(false)
    expect(d.objects.find((x) => x.id === 'crate')!.visible).toBe(true)                // the record untouched: it still renders
    const plan = planFinal(d, 16)
    expect(plan.layers.map((l) => `${l.kind}:${l.id}`)).toEqual(['plate:plate', 'figure:nora', 'view:view_vl1', 'shadows:shadows'])
    expect(plan.layers[2]).toMatchObject({ name: 'Crowd', objects: ['crate'] })      // its visible objects, not its light, not a hidden one
    const empty = withViewLayer(doc([o('room', 'set')]), 'Nobody').doc
    expect(planFinal(empty, 16).layers.map((l) => l.kind)).toEqual(['plate', 'shadows'])   // nothing in it: no layer
    const setApart = withViewLayer(doc([o('room', 'set'), o('street', 'set')]), 'Back', ['street']).doc
    expect(planFinal(setApart, 16).layers[0].name).toBe('room')                         // Main's plate leaves another layer's set out
  })
})
