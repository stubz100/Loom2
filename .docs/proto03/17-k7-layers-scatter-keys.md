<!-- markdownlint-disable MD013 -->
# 17 · K7: view layers, Scatter, keys

Written 2026-12-02 at `e333546`, after K6 closed. The wave of [07](07-plan.md): *Key it here on any declared property; Curves; view layers as a
scene setting; the Scatter object. Done when the crowd of [04](04-walkthrough.md) §6.1 is made with Scatter + the K0 group, on a second place,
with no new code.* The target is [03](03-target.md) §3.1 (view layers) and §10 (keys), and 04 §6.1 (Scatter: *"the one general piece … Blender's
particle or geometry-node instancing, kept simple"*).

**K7a–K7d done 2026-12-02** (§4–§7) — **K7 closed.**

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
| **K7b · Scatter** ✓ | the object and its settings (entities, area or path, count, seed, actions, heading, offset, speed); `scatter.ts` (the seeded expansion into figures, in `sampleDoc`); its place drawn on the floor; *Make them figures* | Vitest: the expansion is pure, seeded and stable over frames; e2e: a Scatter of 6 over an area, its instances walking in the viewport and in the Crowd layer's passes |
| **K7c · keys in Clay** ✓ | *Key it here* / *Clear key* / *Show in Curves* on Clay's declared properties; the values sampled in `sampleDoc`; the Curves view | Vitest: keyed values sampled with their eases; e2e: a light's intensity keyed at 0 and 48, the lane and the curve, the passes at 24 between |
| **K7d · keys in Draft and Post; the crowd rig; the old crowd removed** ✓ | `keyable` declarations, the compositing nodes' keys applied per frame; the rig: on a second place (not E76's street), a Scatter of World's passers on the Crowd layer, its passes into the K0 group, run on the GPU; then D213: D173's crowd clip and D174's walkers removed | the crowd made with Scatter + the K0 group, on a second place, with no new code (07); screenshots to the author |

**Answered** (D213, the author 2026-12-02: *"Old crowd should be removed"*): D173's crowd clip on a face and D174's walkers are removed in K7d, once the Scatter and K0's group have made the crowd on the rig. That is the last step of K7d.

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

## 5. K7b as built (2026-12-02)

- **The record.** `stages.py`: the kind `scatter`, `StageObject.scatter: ScatterSpec`. Its settings:
  - `entities` (each a World character with its version, body and shell copied when picked, as a bound figure takes them);
  - `where` (area or path) and `points` (x, z on the floor; fewer than an area's 3 or a path's 2 is a place still being drawn: none placed);
  - `count`, `seed`, `actions` (clip blocks' sources), `heading` (towards, away, across, along the path), `spread`, `offset`, `speed` (a range);
  - `foot_lock` (the feet planted, as a block's; off for a clip whose figure glides).
  The record refuses a heading along a path it is not on, a speed range the wrong way round, a point that is not x, z, and a count of 0.
- **The expansion** (`suites/stage/scatter.ts`). `instancesOf` turns a scatter into figures with a seeded generator (mulberry32 over the
  seed and the scatter's id):
  - places inside the area (rejection sampling) or along the path (spaced, a little either side);
  - headings against the scene's camera (or along the path) turned by the spread;
  - an entity, a clip, a start within the offset and a speed within the range, each by the seed.
  Each instance is a figure bound to its character (shell, body, detail), locked, an extra (`exact` off: on Main's plate), on its scatter's
  view layer. It walks a floor path long enough for the scene, with one looping block (`loops` 0, `path`). `expanded(doc)` (memoised) adds
  them; `sampleDoc`, `objectSampler`, `blocksReady` and `planFinal` read through it, so the viewport, the clips, the shells, the passes and a
  final's layers treat them as figures (G7).
- **The screen.**
  - *Add scatter* (the Outliner's *Scatters*, the viewport's right-click) puts a 4 × 3 m area where the viewport looks.
  - Its Inspector: the characters as chips; area or path; its place (Path draws it, *Clear the path* starts again); count; seed (↻ the next
    arrangement); the clips (the Motion section's picked clip added, each removed by its ×); heading, spread, offset, speed; plant the feet.
  - *Make them figures* writes the instances as real, unlocked figures with their walks, and the scatter goes.
  - The viewport draws the area's outline or the path (a helper: no pass shows it), not the instances' generated paths. A pick on an
    instance picks its scatter.
- Tests:
  - offline: `test_k7b_scatter.py` 1 (kept; a place being drawn kept; four refusals);
  - Vitest: `scatter.test.ts` 3 (pure and seeded, inside the area, facing the camera, one looping walk each, both characters drawn, another
    seed another arrangement; along a path; none while drawn; the same figures at every frame; on a view layer the final's layer is its
    figures, none on Main's plate); the outliner's groups; the command audit;
  - e2e *a Scatter*: added, a character and the test rig's Walk_RM picked, count 4. The record says so. At frames 0 and 48 four figures bound
    to the character, walking. Put on *Crowd*, the final's layers are plate, the character, view and shadows. Screenshot `k7b-scatter.png`.

## 6. K7c as built (2026-12-02)

- **The keyable properties, declared once** (`suites/stage/propKeys.ts` `KEYABLE`): a light's intensity, colour and softness, and any
  object's visibility. Each declares its label, the objects it belongs to, its kind (a number with its range, a colour, a yes/no) and how it
  is read and written. Transforms (so scale), cameras (so the lens) and skeletons keep the keys they had.
- **The record.** `keyframes.props`: an object's id, then the property's path, then its keys (a frame, a value, the ease into it: linear, ease
  or hold). `keyframesOf` carries it, so every edit that spreads the keyframes keeps it. *Remove keys here* removes the properties' keys at
  that frame, and an object deleted takes its keys with it.
- **The values.** `valueAt` gives the first key's value before the keys and the last's after. Between two keys it eases by the later key's
  ease, and `hold` keeps the earlier value until the later key. A colour blends channel by channel; a yes/no holds. `sampleDoc` and
  `objectSampler` apply them (`sampleProps`), so the viewport, the passes and the Inspector show the value at the playhead.
- **The screen.**
  - Each keyable field in the Inspector has its key button: ◆ is a key at the playhead (a click clears it), ◇ is keyed elsewhere or not at all
    (a click keys the value shown).
  - The field's label and the button's right-click offer *Key it here*, *Clear key* and *Show in Curves*: commands `stage.prop.key`,
    `stage.prop.clear` and `stage.prop.curves`, acting on the property last pressed.
  - A keyed property's field writes its key at the playhead (its keys are what it is); an unkeyed one writes its value.
  - The timeline has a lane per keyed property (`prp:<object>|<path>`): diamonds moved, removed and eased (*Straight into*, *Ease into*,
    *Hold until* this key) through the timeline's own key handling.
  - **Curves** (`CurvesView.tsx`, the transport's *Curves*): one band per keyed property. A number is drawn as its curve within its keys'
    span, a colour as its blend, a yes/no as its steps; the playhead is marked. A key is dragged in time and (a number) in value, one undo step
    on release; its right-click gives its ease or removes it.
- Tests:
  - Vitest 880: `propKeys.test.ts` 2 — the values (straight, eased, held, before and after, a colour, a yes/no, the declared four), the
    edits (one key per frame, eased by default, carried by `keyframesOf`, the scene read with them, hold, a move refused onto another key,
    moved in time and value, visibility, removed at a frame, a lane emptied);
  - e2e *keys on any property*: a light's intensity keyed at 0 (◇) and at 48 (its field, keyed), its lane with two diamonds, 3.5 at frame 24
    in the scene and the Inspector; Curves' band with two keys; *Hold until this key* (1.0 at 40); a key dragged later. Screenshot
    `k7c-curves.png`.

## 7. K7d as built (2026-12-02)

- **Keys on a node's settings.** A field is keyable where its kind declares it (`p(..., keyable=True)`, the declaration `/graphs/kinds`
  carries — T8): Over's soft edge, region grown and edge kept; Mask from depth's and Where the depth differs' grow; Shade's keep around —
  the compositing nodes, which make their frames one by one on the CPU. An AI node's settings are not keyable until its model takes them per
  frame.
  - The record: `Node.keys` (a setting's name → its keys: a frame of the sequence the node makes, 0 the first; a value; the ease into it).
    `compile.validate` refuses a key on a setting not declared keyable (and says which are), two keys at one frame, a value out of the
    setting's range, an empty lane. The fingerprint sees the keys only when there are some, so every take made before K7d still matches.
  - The run: `with_keys` hands the node's keys to its settings; `at_frame(p, i)` is the settings at frame `i` (Clay's eases: straight, ease,
    hold; a whole-number setting rounded).
  - The screen (Draft and Post's Inspector): a node with keyable settings shows a frame slider (its keys marked, a mark's click goes there);
    a keyable field has ◆ / ◇; a keyed field shows and writes its value at that frame. A setting's label's right-click offers *Key it here*
    and *Clear key* (`clay.draft.prop.key`, `clay.draft.prop.clear`); on a setting not keyable *Key it here* is greyed and says why
    (`whyNotKeyable`; a greyed menu item now carries its command's `why` as its tooltip, every menu).
  - Fixed on the way: Escape did not close a right-click menu whose items were all greyed.
- **The crowd rig** — the rig (`engine/spikes/k7d_rig.py`, a hard-linked copy of Followed — its three passers have shells):
  - **a second place through the product:** *Limestone street* — its picture by Klein 9B (37 s, 8.8 GB), its set fitted by MoGe-2 (6 s,
    1.7 GB: a street 11.9 m wide, 30 m long), baked in the page;
  - **the scene:** the built set, the picture's camera, a Scatter of the three passers (8, seed 7, *Walk_Loop*, towards the camera) on a
    *Crowd* view layer over the floor 5–11 m ahead;
  - **the final**, made in the page (headed Edge on Vite, no job running): 81 frames at 16 fps in 22 s — the plate the built set
    (method `set`), `view_crowd` (clay, depth, pose of the eight alone on grey), the shadows;
  - **E77's group as content** (`engine/spikes/k0/e77.graph.json`), its scene passes pointed at this final (`view_crowd`'s clay and depth,
    the plate's beauty) and its frames at 0 / 40 / 80 — run through the queue, one job at a time, 302 s: three Redraws (Klein 9B, 13–29 s,
    ≤ 9.2 GB), Clip from depth (LTX-2.3 distilled fp8, 169 s, 9.5 GB), Matte (66 s, 3.4 GB), Mask from depth (0.7 s) and Over (8.8 s) on
    the CPU;
  - **seen:** at seed 77 Klein left the three nearest people as clay on frame 80's still (the clip held it). A second take of that Redraw at
    seed 78 — the product's own way, its seed set and the stale rendered (40 s, 9.0 GB; the clip 134 s, the matte 30 s, the Over 9 s made
    again, nothing above) — draws them all. The crowd walks the limestone street on all three frames: **made with Scatter + the K0 group,
    on a second place, with no new code.** Sheets: `engine/spikes/out/k7d/k7d_sheet.png` (seed 78), `k7d_sheet_seed77.png`.
- **D213: the old crowd removed.** D173's crowd clip on a face (`SetFace.crowd`, `queue_crowd` → `crowd_start_landed` → `queue_crowd_loop` →
  the loop's tone lock → `crowd_landed`) and D174's walkers (`SetFace.walkers`, `walker_places` / `walker_masks` / `edge_fade`,
  `queue_walkers_matte`, `walkers_matte_landed`): their records, jobs, routes (`/set/crowd`, `/set/walkers`), capabilities
  (`experimental.walkers`, `set.loop_models`), the set-run fields (`crowd_strength`, `loop_model_id`, `loop_preset`) and sentences, the
  viewport's video planes (`stage/crowd.ts`), the set builder's rows, forms and commands. Kept: what they made (the lineage kinds
  `set-crowd` / `set-walkers`, its assets in the Bin) and a clip's matte (`MatteSequence.clip_id`, the Matte node's). A record that had a
  crowd, walkers or their run settings reads without them.
- Tests:
  - offline 1042 passed: `test_k7d_node_keys.py` 3 (the declared four kinds and none on an AI node; the values between keys; refused off the
    declaration, twice at a frame, out of range, empty; the fingerprint unchanged without keys, the same whatever the order; Mask from depth
    and Over growing frame by frame); the set run's record reads an old crowd away; `test_crowd_d173.py` and `test_walkers_d174.py` removed;
  - Vitest 880: `nodeKeys.test.ts` 3 (keyable or why not; written, read, taken out; the frames from the node's take or its input's);
    `crowd.test.ts` removed;
  - e2e 110/110 alone: *keys on a node's settings* (Mask from depth's grow keyed at 0 and 30 from the Inspector, 5 at 15, the marks, a greyed *Key
    it here* on a setting not keyable with its reason, Escape closing it, no keys on a GPU node; screenshot `k7d-node-keys.png`); the set's
    scenario checks no crowd or walkers are left on a face.
