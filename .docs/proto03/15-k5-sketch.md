<!-- markdownlint-disable MD013 -->
# 15 · K5: the sketch layer

Written 2026-12-01 at `0cdff09`, after K4 closed. The wave of [07](07-plan.md), asked for by the author at Q11 (*"I would do that sooner than K7, but
not now"*, [09](09-answers.md)): *strokes drawn in Clay's viewport over the blocking, kept in the scene and keyed on its timeline (Grease
Pencil-like), for boarding a shot before or during 3D; a Scene pass* sketch *a node can read as a scribble guide. A short study first (which
models take a scribble well on 16 GB). Done when a shot boarded with strokes only has its sketch pass read by a picture node on the rig;
mouse-first drawing (no pen, D19).*

**K5a (the study, E81) done 2026-12-01 → D212** (§2); **K5b–K5e done the same day** (§5–§8) — **K5 closed 2026-12-01**: a shot boarded with strokes only became a still and a clip on the rig. The author's look 2026-12-02: D212 held.

## 1. What exists

| Part | Where | What it gives the sketch |
| --- | --- | --- |
| **The scene** | `stages.py` `Stage` (objects, cameras, keyframes, tracks, the length), Clay's viewport (`frontend/src/suites/stage/engine.ts`, three.js) | the place the strokes live and are drawn; the timeline the keys sit on |
| **The passes** | `engine.renderPasses` (clay, depth, normal, mask, pose — `passes.ts` `PASS_NAMES`), uploaded as `stage-pass` assets (`POST /stages/{id}/passes`) and, per frame, into a final's layers | the route a sketch pass takes: rendered from the shot camera, uploaded like the others |
| **The readers** | Draft's Scene pass and Redraw (K3a: Klein 9B, image 1 the clay with the clay lead, `STAGE_CLAY_LEAD`); picture to clip after it | what reads the sketch: Redraw with a sketch lead in place of the clay one |

## 2. K5a — E81: which installed model reads a mouse sketch (2026-12-01)

`engine/spikes/e81_scribble.py`; three sketches at the Draft size, black strokes on white, drawn by code the way a mouse draws (the lines
wobble, one width): *traced* at frames 0 and 80 of Followed's shot 2 (the set's outlines from its clay pass, Nora as a stick figure from her
keypoints) and a *board* of strokes only (a street in perspective, the shop fronts, three stick figures). Three readers, two seeds each,
through the product's own jobs (18 jobs, one at a time, no fault):

| Reader | How | Warm time | Peak VRAM | Follows the board (stroke pixels with an edge within 8 px; chance 0.80) | Strokes left as drawn lines |
| --- | --- | --- | --- | --- | --- |
| **Klein 9B** | t2i, the sketch as image 1, a sketch lead (as the stage still reads the clay) | **7.8 s** | 9.0 GB | 0.84 | **15 %** |
| FLUX.2 dev (Turbo) | the same | 49 s | 9.1 GB | 0.68 | 39 % |
| Qwen-Image-Edit 2509 | edit by instruction on the sketch (Instruct) | 16 s | 9.1 GB | 0.85 | 27 % |

By eye (`out/e81/e81_sheet.png`):
- **Klein 9B:** the three people stand where the sticks stand, at their size; the street's perspective is kept; the boxes become real shop
  fronts.
- **FLUX.2 dev:** draws the people larger and nearer than the sticks.
- **Qwen:** keeps the drawn geometry most literally, but makes a bare, plain street of it.

On the traced sketches every reader puts Nora where her stick is and lets the faint outlines go (the words carry the place).

The edge score is weak: a picture made from another sketch scores almost as high, since dense street pictures have an edge near most strokes.
The verdict is by eye, the score only says FLUX.2 drifts.

**→ D212: the sketch is read by Klein 9B** — Redraw with the sketch as image 1 and the sketch lead (E81's), Qwen kept in reach as the literal
alternative (a model card on Redraw, as D186 puts them), FLUX.2 not offered for it.

## 3. The design

- **The record.** `Stage.sketch`: layers (id, name, colour, shown), each with **keys** (a frame and its strokes); a stroke is its points in the
  scene (world space, as Grease Pencil keeps them), its width in pixels and its colour. A key holds until the next one (Grease Pencil's rule);
  before a layer's first key it shows nothing. Written with the stage (house rule 4), its revision moving.
- **Drawing, mouse-first** (rule 3, D19):
  - *Draw* and *Erase* are tools on Clay's viewport toolbar (buttons with their accelerators in the tooltips).
  - Press and drag draws a stroke: the mouse's points are simplified and laid on the drawing plane, which faces the camera looked through
    and passes through the point the view orbits.
  - A stroke is erased by a click or a drag across it; Delete and a right-click menu on a stroke do the same.
  - The *sketch bar* over the viewport (shown with Draw and Erase) holds the layers: pick the one drawn on, show or hide, add, rename and
    remove (its right-click), the colour, and the width a new stroke takes. It sits where the tools are, not in the Inspector, which shows the
    selection.
- **Keyed on the timeline.** A *Sketch* lane in Clay's timeline shows each layer's keys as diamonds. *Key the drawing here* copies what shows at
  the playhead into a new key, and *Blank key here* starts an empty one; both are on the lane's right-click menu and buttons. A stroke drawn
  goes into the key showing at the playhead (a key at frame 0 is made when the layer has none).
- **The sketch pass.** The strokes alone, black on white, from the shot camera at the frame (the key that holds there), at the pass's size.
  It is a sixth pass beside clay, depth, normal, mask and pose, rendered and uploaded the same way when the scene has strokes, and read by a
  Scene pass node as `sketch`.
- **Its reader.** Redraw takes a sketch picture with the sketch lead in place of the clay lead (D212), told by the picture's own meta (the pass
  it came from). Draft's stack shows it like any still; a clip follows from it as from any still.

## 4. The waves

| Wave | What | Done when |
| --- | --- | --- |
| **K5a · the study** ✓ | E81 (§2) → D212 | a reader chosen by measure |
| **K5b · the sketch in the scene** ✓ | `Stage.sketch` (layers, keys, strokes); the engine draws the strokes; *Draw* / *Erase* in Clay's viewport; the sketch bar; the stage's undo | strokes drawn with the mouse are kept with the scene and come back on open (Vitest: the simplify, the plane, the key at a frame; e2e: a stroke drawn, saved, reloaded) |
| **K5c · keyed on the timeline** ✓ | the *Sketch* lane, its keys, *Key the drawing here* / *Blank key here*, the hold rule in the viewport | a drawing changes at its keys while the playhead moves |
| **K5d · the sketch pass and its reader** ✓ | `sketch` among the passes, rendered and uploaded; Scene pass `sketch`; Redraw's sketch lead; a starter *From a sketch* (the sketch pass → Redraw → Picture to clip) | the compiled Redraw job equals E81's Klein job for the same picture (offline) |
| **K5e · the rig** ✓ | a shot boarded with strokes only — no figures, no set — drawn through the product with the mouse, its sketch pass read by Redraw on the rig, then its clip | the still and the clip on the rig, screenshots to the author |

## 5. K5b as built (2026-12-01)

- **The record.** `stages.py`: `Stage.sketch` holds up to 32 layers, each `SketchLayer` (id, name, colour, shown, keys up to 2000). The keys
  are kept in frame order, one per frame. A `SketchKey` holds up to 2000 strokes. A `SketchStroke` is 2–4000 points, each x, y, z in the scene,
  with a width of 0.5–48 px and a colour. The stage save keeps `sketch` with the rest (`StageStore.put`'s kept fields); a scene from before
  reads as none.
- **The pure parts.** `frontend/src/suites/stage/sketch.ts`:
  - `simplify` (Ramer–Douglas–Peucker over the screen points), `keyAt` / `drawingAt` (a key holds until the next, nothing before the first);
  - the edits: `withStroke` (into the key that holds, else a key at the playhead), `withoutStrokes`, `withLayer`, `layerPatched`,
    `withoutLayer`;
  - `onPlane` (the drawing plane) and `distToLine` (the eraser's reach).
- **The engine.**
  - The strokes showing at the frame are drawn as fat lines (three's `Line2`, the width in pixels), over everything, kept out of the other
    passes (`hideHelpers`).
  - `beginStroke` / `extendStroke` / `endStroke` lay the mouse's points on the plane facing the camera looked through, through the point the
    free view orbits (the shot camera's target in the camera view; 5 m ahead when that is behind). The points are thinned as the screen saw them
    and kept to the millimetre.
  - `strokeAt` finds the stroke under the pointer (within 8 px of its line on the screen).
- **The store.** The tools `draw` and `erase`, the layer drawn on and the width. Each edit is one undo step: a stroke drawn (a layer made when
  the scene has none, the key at the playhead), strokes erased, a layer added, changed or removed.
- **The viewport.**
  - *Draw* (`D`) and *Erase* (`E`) sit on the gizmo bar and in the right-click menu.
  - With Draw, a press-drag draws; the press selects no text, and the orbit is held.
  - With Erase, a click or a drag across takes strokes away; a right-click on a stroke offers *Erase this stroke*.
  - The sketch bar is shown with these tools.
  - The default colour is a warm orange, legible on the viewport's dark grey; the sketch pass will draw every stroke black on white (K5d).
- Tests: `sketch.test.ts` 4 (the thinning, the hold rule, drawing into keys, the plane and the eraser); `test_k5b_sketch.py` 1 (kept through a
  save in frame order, a point that is not x, y, z / two keys at one frame / a colour that is not one / a one-point stroke refused). e2e *the
  sketch layer*: a wavy stroke dragged with the mouse is kept in a key at frame 0, thinned but still a curve, erased by a drag across it,
  brought back by Undo, and there after a reload. Screenshot `k5b-sketch.png`: the stroke in the viewport and, from its own angle, in the
  camera's corner picture.

## 6. K5c as built (2026-12-01)

- **The lanes.** Clay's timeline has a lane per sketch layer (`skt:<id>`, *sketch · ‹name›*, *(hidden)* when it is). Its keys are diamonds,
  each titled with its stroke count and the hold rule. A click goes there, a drag moves the key (refused onto a frame that has one), and a
  right-click moves it to the playhead or removes it, through the timeline's own `moveKey` / `removeRowKey`. Picking a lane picks the layer
  drawn on. The lane's own key button keys the drawing there, and the lane's right-click offers both kinds of key and the tools.
- **The keys.** *Key the drawing here* (`stage.sketch.key.here`) makes a key at the playhead as a copy of the drawing that shows there (its
  own copy: an edit after leaves the earlier key alone). *Blank key here* (`stage.sketch.key.blank`) makes an empty one. Both are on the
  sketch bar and the lane's right-click; a key already there makes nothing. The pure parts are `withKeyHere`, `withoutKeyAt` and
  `withKeyMoved` (`sketch.ts`).
- **What is drawn into.** The sketch bar says which key a new stroke goes into: *key at 24*, *drawing into the key at 0* (the one that holds
  at the playhead), *no key before 3: a stroke makes one here*. The viewport shows the holding keys as the playhead moves (K5b's
  `drawingAt`).
- Tests: `sketch.test.ts` +1 (a key copies, a stroke goes into the key that holds, the hold rule, a blank key, moved, refused, removed). The
  e2e *the sketch layer* goes on: frame 24, *Key the drawing here* → keys 0 and 24 with a stroke each; a stroke drawn at 24 goes into it (0
  untouched); the lane shows two diamonds; at 10 the bar says the key at 0 holds. Screenshot `k5c-sketch-keys.png`.

## 7. K5d as built (2026-12-01)

- **The sketch pass.** `sketch` is the sixth pass (`passes.ts` `PASS_NAMES`, `recipes.STAGE_PASSES`). The engine's `sketchShot` draws the
  strokes that show at the frame (each shown layer's holding key) alone in a scene of their own, black on white, through the camera at the
  pass's size, a stroke's width in the pass's pixels. Clay's passes (`renderPasses`, at the playhead) include it only when strokes show
  there; it is uploaded like the others (`POST /stages/{id}/passes`, a `stage-pass` asset whose record says `pass: sketch`).
- **Per frame, in a final.** When the scene has strokes, the plate layer of a final also gets a `sketch` pass over the final's frames (the
  key that holds at each frame — `finalShot.passesOf`, the sequence kind `sketch`). It is not one of the plate's required passes
  (`LAYER_PASSES`), and a *Scene pass* node reads it as `sketch`.
- **Its reader.** Redraw reads the picture's own record: a picture whose `pass` is `sketch` is read as E81 read it (D212). The job is a t2i of
  the clay method's measured model (Klein 9B; `kinds.sketch_model`), `prompt_mode` text, the sketch lead (`graphs.STAGE_SKETCH_LEAD`, E81's
  words) then the node's words. The sketch is image 1 (the first reference) and the deck follows it. The size is the node's, else the still
  size at the pass's aspect.
  - Another model is refused by name. FLUX.2 drew the people larger and nearer in E81; Qwen, the literal alternative, is not wired.
  - People and figures, which are the clay's settings, are refused too (T8): the job would not run them.
  - A clay pass still makes the Stage shot.
  - The still Redraw makes is no longer a pass (`pass` dropped from its meta), so a Redraw after it reads it as a still.
- **The starter.** *From a sketch* (`from_sketch`; `clay.draft.new.fromSketch` in Draft's empty state, `PenLine`) wires the scene's sketch pass
  (a picture from the Bin) → Redraw (the version's words, its Still form's deck and encoder) → Picture to clip (the version's Image to video
  form, as From a still). The scene's passes are rendered first when missing or stale. Without strokes for the camera it says so and makes
  no draft.
- **Done when:** the compiled Redraw job equals E81's Klein job for the same picture (offline: `test_k5d_sketch_pass.py`). The spike's own
  `reader_recipe` and Redraw's recipe are equal as the queue parses them, and both compile to the same ComfyUI graph and prompt; the lead is
  E81's word for word.
- Tests: offline 1045 passed (`test_k5d_sketch_pass.py` 4: the parity, the clay pass and the refusals, the pass names, the starter). Vitest 874
  (`sketch.test.ts` +1 `hasStrokes`, `finalShot.test.ts` +1 the plate's sketch pass).
- e2e *the sketch pass and its reader*: a scene with two strokes where its camera looks; Draft's *From a sketch* renders six passes; the
  sketch pass is more than 90 % white with dark strokes and no colour (the strokes are orange in the scene); the wiring is sketch_pass →
  still → clip; *Render the stale* runs the still as a t2i with the sketch as image 1 and the sketch lead, then the clip. Screenshot
  `k5d-from-a-sketch.png`.

## 8. K5e — the rig (2026-12-01)

`engine/spikes/k5e_rig.py` (with its browser half `frontend/e2e/spikes/k5e.run.mjs`). A fresh project runs on a private orchestrator with the
engine on 8188, and the e2e build is served on 1420. Headless Edge draws on SwiftShader: the driver checks that WebGL is not the card's
before it starts (rule 10).

**The steps, all through the product:**

1. Open the shot's Clay (a new scene: no objects, one camera) and look through its camera.
2. Pick *Draw*, set the width to 4, and drag E81's board with the mouse inside the camera's frame. This is 42 strokes and 792 points: the
   street, the shop fronts with windows and awnings, three stick figures, the same wobble as E81's (seed 7).
3. In Draft, pick *From a sketch*, write the words into the still's prompt and the clip's in the Inspector, and press *Render the stale*.

Two runs, each with a fresh project and a cold engine; one job at a time, no fault:

| Run | Drawn | The still (Klein 9B t2i, 1280×720, the sketch as image 1) | The clip (Wan 2.2 i2v, 832×480, 81 frames) |
| --- | --- | --- | --- |
| 1 | 42 strokes kept in 29 s | 54.5 s (seed 2117600720) | 138 s (seed 808283772) |
| 2 | 42 strokes kept in 29 s | 38.5 s, 7.34 GB at its peak (seed 2009169716) | 176 s, 8.67 GB (seed 1856560652) |

The VRAM peaks come from the engine's system_stats, sampled every second while each job runs (run 2; run 1 had no sampler).

**By eye** (`out/k5e/k5e_sheet.png`, `out/k5e/run1/k5e_sheet.png`), both runs:

- The three people stand where the sticks stand, at their sizes, the old man with his newspaper, the green coat and the red coat as the
  words say.
- The street keeps the drawn one-point perspective and the drawn boxes became shop fronts with windows. No stroke was left as a drawn line.
- The clips walk the three towards the camera, and the camera holds as told.

**Found and fixed:** the viewport's *Empty stage* hint showed over a board of strokes. A scene with strokes is not empty now
(`hasStrokes`, e2e *the sketch layer*).

Screenshots: `k5e-board.png` (the board in Clay through the camera), `k5e-sketch-pass.png`, `k5e-still.png`, `k5e-clip.png`, and the sheets.
