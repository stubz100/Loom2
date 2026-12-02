<!-- markdownlint-disable MD013 -->
# 17 · K7: view layers, Scatter, keys

Written 2026-12-02 at `e333546`, after K6 closed. The wave of [07](07-plan.md): *Key it here on any declared property; Curves; view layers as a
scene setting; the Scatter object. Done when the crowd of [04](04-walkthrough.md) §6.1 is made with Scatter + the K0 group, on a second place,
with no new code.* The target is [03](03-target.md) §3.1 (view layers) and §10 (keys), and 04 §6.1 (Scatter: *"the one general piece … Blender's
particle or geometry-node instancing, kept simple"*).

**K7a done 2026-12-02** (§4). **Next: K7b** (Scatter).

## 1. What exists

| Part | Where | What K7 takes from it |
| --- | --- | --- |
| **A scene's objects** | `stages.py` `StageObject` (figures, sets, props, meshes, planes, lights); a figure's clip blocks (`Stage.tracks`, `MotionBlock`: a library clip or a template, start, loops — 0 walks the figure's floor path — speed, in place, path); its floor path (`path`); its binding to an entity (`profile_id`, `version`, its shell) | a Scatter's instances **are** figures: an entity's shell playing a block along a path |
| **The split for a final** | `finalShot.planFinal`: the plate, a layer per *exact* figure or prop, the shadows; a figure with `exact` off is an *extra* on the plate (D184) | view layers say this as a scene setting (03 §3.1), not a method |
| **The crowd today** | a face's crowd clip (`SetFace.crowd`, D173) and walkers cut from a loop (`SetWalkers`, D174) in `place_sets.py`; E77's crowd on grey (a final with only the walkers, its plate's clay and depth) and E78's two cards | the K0 group reads exactly that: a final layer's clay and depth with **only the crowd** on grey, and the street's plate |
| **The K0 group** | `engine/spikes/k0/e77.graph.json`: three scene passes → three frames → three Redraws → Clip from depth (the two later stills held) → Matte → Mask from depth → Over onto the street | the recipe the author saves to the Library (K8) and drops into the next crowded shot |
| **Keys** | the timeline's keys: objects' transforms, cameras, skeletons, sketch keys (K5c); `anim.ts` samples a document at a frame (`sampleDoc`) | *Key it here* generalises them to any declared property |

## 2. The design

### 2.1 View layers (03 §3.1)

A scene has **view layers**: named parts rendered apart (*Main*, *Crowd*, *Nora*). An object belongs to one (`StageObject.view_layer`; none is
*Main*). This is Blender's exclusion:

- **Main** is what the scene renders today: the plate, the exact figures and props as their own layers, the extras on the plate, the
  shadows. Objects on any other view layer are **not** in Main's passes.
- **Every other view layer** becomes one layer of a final: **its objects alone**, rendered with clay, depth and pose over the final's frames,
  on grey (no set, no other object). This is E77's crowd final as a setting, with no second stage.
- The Outliner groups objects by view layer. The object's Inspector picks its layer (*Main*, a layer, *New view layer…*). A view layer is
  renamed, hidden in the viewport or removed (its objects go back to Main) from its right-click.
- A *Scene pass* node reads a view layer's passes like any layer's (`layer: view:<id>`).

### 2.2 Scatter (04 §6.1)

A **Scatter** is an object (`kind: "scatter"`) that places **instances of entities** over an area or along a path:

| Setting | Meaning |
| --- | --- |
| entities | the World entities it draws from (characters, or later props), each instance one of them in turn by the seed |
| where | an area (a polygon clicked on the floor, as a figure's path is) or a path (instances spaced along it) |
| count, seed | how many, and which arrangement; the same seed gives the same crowd |
| actions | the clips an instance plays (*Walk*, *Walk slow*), one each by the seed, looped along its heading |
| heading | along the path, or a direction (*towards the camera*, *away*, *across*), with a spread in degrees |
| offset, speed | each instance's start frame spread and its speed range (0.8–1.2) |

**Instances are ordinary figures.** `scatter.ts` expands a Scatter into figures (an entity's shell, its version, a floor path from its place
and heading, a looping block of its action at its offset and speed) whenever a document is sampled (`sampleDoc`). So the viewport, the shells,
the clips, the path walking, the passes and the keypoints are the ones every figure has, and none of them knows the word *crowd* (G7). The
expansion is pure and seeded: the same document gives the same instances on every machine and every frame. Instances are not stored. *Make
them figures* (its right-click) writes them as real objects when the author wants to move one by hand.

A Scatter on the **Crowd** view layer is 04 §6.1's crowd: its view layer's clay and depth are what K0's group reads.

### 2.3 Keys on any property (03 §10)

- **Key it here** on a property's right-click (and its key button), **Clear key**, **Show in Curves**. A key is a value at a frame; between
  keys the value eases (linear, ease, hold — the camera's eases).
- **In Clay** (K7c): every keyable declared property of an object, a light and a camera (a light's intensity and colour, the camera's lens,
  an object's visibility and scale). Today's transform keys stay as they are and show in the same lanes.
- **In Draft and Post** (K7d): a node property is keyable only where its kind can vary it in time (a declaration, `keyable`; T8). Elsewhere
  *Key it here* is greyed and its ? says why. The first keyable ones are the compositing nodes' (Over's softness, a mask's growth), which run
  per frame on the CPU; an AI node's parameter becomes keyable when its model can take it per frame.
- **Curves**: the timeline's second view (with the lanes), one curve per keyed property, its keys dragged in time and value, its ease picked on
  the key's right-click.

## 3. The waves

| Wave | What | Done when |
| --- | --- | --- |
| **K7a · view layers** ✓ | `Stage.view_layers` and `StageObject.view_layer`; Main excludes the others; a final gets a layer per other view layer (its objects alone: clay, depth, pose on grey); the Outliner by view layer, the Inspector's pick, the right-click; *Scene pass* `view:<id>` | offline: a final's plan with a Crowd layer (Main without its objects); Vitest: the plan and the exclusion; e2e: two figures, one moved to *Crowd*, a final made — its Crowd layer's frames show only that figure |
| **K7b · Scatter** | the object and its settings (entities, area or path, count, seed, actions, heading, offset, speed); `scatter.ts` (the seeded expansion into figures, in `sampleDoc`); its place drawn on the floor; *Make them figures* | Vitest: the expansion is pure, seeded and stable over frames; e2e: a Scatter of 6 over an area, its instances walking in the viewport and in the Crowd layer's passes |
| **K7c · keys in Clay** | *Key it here* / *Clear key* / *Show in Curves* on Clay's declared properties; the values sampled in `sampleDoc`; the Curves view | Vitest: keyed values sampled with their eases; e2e: a light's intensity keyed at 0 and 48, the lane and the curve, the passes at 24 between |
| **K7d · keys in Draft and Post; the crowd rig** | `keyable` declarations, the compositing nodes' keys applied per frame; the rig: on a second place (not E76's street), a Scatter of World's passers on the Crowd layer, its passes into the K0 group, run on the GPU | the crowd made with Scatter + the K0 group, on a second place, with no new code (07); screenshots to the author |

**Open for the author** (they decide what K7b retires, not this wave): D173's crowd clip on a face and D174's walkers are crowd-only code (04 §6.1
counts 140 mentions in `place_sets.py`). Once a Scatter and the group make the crowd on the rig, are they removed (G7), or kept beside the Scatter
for places that already use them?

## 4. K7a as built (2026-12-02)

- **The record.** `stages.py`: `ViewLayer` (an id, a name, `shown`), `Stage.view_layers` (up to 16; Main is not listed) and
  `StageObject.view_layer` (none is Main). A model validator refuses two layers with one id and an object naming a layer the scene does not
  have, so removing a layer takes its objects back to Main in the same edit. The stage save keeps `view_layers`.
- **The final.** `finals.py`: a layer kind `view` (`LAYER_PASSES`: clay, depth, pose; method `stage`; id `view_<id>`, the name a Scene pass
  node finds it by). The assembly and the composition stack only plates, shadows, figures and props, so a view layer is passes and nothing to
  perform.
- **The plan** (`finalShot.planFinal`):
  - Main's plate, figures, props and extras leave out every object on another view layer (`inMain`). A Main render hides those objects, but
    not their lights.
  - Each view layer with something visible becomes a layer: `objects` its visible objects but its lights, rendered alone on grey
    (`alone()`: nothing of the set or the other layers, the lights kept).
- **The pure parts** (`suites/stage/viewLayers.ts`): `inMain`, `objectsOf`, `shownInViewport`, `withViewLayer`, `withoutViewLayer`,
  `viewLayerPatched`, `withObjectIn`.
- **The screen.**
  - The Outliner's *View layers* group: its *New…*, a row per layer with its count, the viewport's eye, and its right-click (rename, show or
    hide, put the selected object in it, remove — asked).
  - An object's row names its layer. Its Inspector picks Main, a layer or *New view layer…*.
  - *New view layer…* (`stage.viewLayer.new`) is also on the object's right-click and takes the selected object with it.
  - The viewport draws through `shownInViewport`: a hidden layer is hidden there and nowhere else.
- Tests:
  - offline: `test_k7a_view_layers.py` 2 (kept and refused; a final's `view_vl1` with its three passes, a missing pass or another id refused);
  - Vitest: `viewLayers.test.ts` 2 (the edits, Main, the eye, the plan — its visible objects but its lights, an empty layer none, a set on
    another layer out of the plate); the outliner's groups; the command audit;
  - e2e *view layers*: a room, a figure and a crate. The crate goes into *Crowd* from its Inspector; the Outliner says it; the eye hides it.
    The final's layers are plate, figure, `view_vl1` and shadows, with the three passes. The view layer's clay is more than 85 % the clay's
    own grey (the crate alone), the plate's less (the room). Screenshot `k7a-view-layers.png`.
