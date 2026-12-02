// K7a (proto03 17 §2.1, 03 §3.1): view layers — parts of the scene rendered apart. An object belongs to one (`view_layer`; none is Main).
// Main renders as a scene does today and leaves out every other layer's objects; each other layer is one layer of a final, its objects
// alone. `shown` is the viewport's eye only: a hidden view layer still renders. The pure parts; the final's plan reads them (finalShot.ts).
import type { StageDoc, StageObject } from '../../api/types'

export interface ViewLayer { id: string; name: string; shown: boolean }

export const viewLayersOf = (doc: StageDoc): ViewLayer[] => ((doc as { view_layers?: ViewLayer[] }).view_layers ?? [])
export const layerOf = (o: StageObject): string | null => (o as { view_layer?: string | null }).view_layer ?? null

/** An object in Main: no view layer, or one the scene no longer has. */
export function inMain(o: StageObject, doc: StageDoc): boolean {
  const v = layerOf(o)
  return !v || !viewLayersOf(doc).some((l) => l.id === v)
}

/** The objects of a view layer (visible or not — the caller asks). */
export const objectsOf = (doc: StageDoc, id: string): StageObject[] => doc.objects.filter((o) => layerOf(o) === id)

/** The viewport's document: the objects of a hidden view layer are not drawn (renders are untouched). */
export function shownInViewport(doc: StageDoc): StageDoc {
  const hidden = new Set(viewLayersOf(doc).filter((l) => !l.shown).map((l) => l.id))
  if (!hidden.size) return doc
  return { ...doc, objects: doc.objects.map((o) => (hidden.has(layerOf(o) ?? '') ? { ...o, visible: false } : o)) }
}

/** A new view layer's id: `vl1`, `vl2`, … the first free. */
export function newViewLayerId(doc: StageDoc): string {
  const have = new Set(viewLayersOf(doc).map((l) => l.id))
  let i = 1
  while (have.has(`vl${i}`)) i++
  return `vl${i}`
}

/** A view layer added (and, when `objectIds` are given, those objects moved into it). */
export function withViewLayer(doc: StageDoc, name: string, objectIds: readonly string[] = []): { doc: StageDoc; id: string } {
  const id = newViewLayerId(doc)
  const layers = [...viewLayersOf(doc), { id, name: name.trim() || 'View layer', shown: true }]
  const objects = doc.objects.map((o) => (objectIds.includes(o.id) ? { ...o, view_layer: id } : o))
  return { doc: { ...doc, view_layers: layers, objects } as StageDoc, id }
}

/** A view layer removed: its objects go back to Main in the same edit (the server refuses an object naming a layer that is gone). */
export function withoutViewLayer(doc: StageDoc, id: string): StageDoc {
  return { ...doc, view_layers: viewLayersOf(doc).filter((l) => l.id !== id), objects: doc.objects.map((o) => (layerOf(o) === id ? { ...o, view_layer: null } : o)) } as StageDoc
}

export function viewLayerPatched(doc: StageDoc, id: string, patch: Partial<Omit<ViewLayer, 'id'>>): StageDoc {
  return { ...doc, view_layers: viewLayersOf(doc).map((l) => (l.id === id ? { ...l, ...patch } : l)) } as StageDoc
}

/** An object put in a view layer (null: Main). */
export function withObjectIn(doc: StageDoc, objectId: string, id: string | null): StageDoc {
  return { ...doc, objects: doc.objects.map((o) => (o.id === objectId ? { ...o, view_layer: id } : o)) } as StageDoc
}
