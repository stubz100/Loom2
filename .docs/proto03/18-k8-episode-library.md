<!-- markdownlint-disable MD013 -->
# 18 · K8: the episode bench and the library

Written 2026-12-03 at `6735cb3`, after K7 closed and the author answered Q13 and Q14 (D214). The wave of [07](07-plan.md): *Episode as a
FilmCraft bench: the author picks shots, each becomes a movie strip (Q13, Q14), arranged, trimmed and processed there (CE1–CE5); the library's
groups and scenes go in as copies that remember their source; the crowd, walkers and street generator retired into content (Q9). Done when an
episode cut from picked shots renders on the bench; D173 / D174 / D143 paths removed with their tests moved to the general parts.* The target
is [03](03-target.md) §11 (the episode) and §13 (the library), and [04](04-walkthrough.md) §4 and §6.3.

**K8a–K8e done 2026-12-03** (§5–§10) — **K8 closed 2026-12-03.**

## 1. What exists

| Part | Where | What K8 takes from it |
| --- | --- | --- |
| **The cut** | `cuts.py` (D126, CE1–CE5): a FilmCraft project per cut, its tracks, sound, colour, captions, delivery; its takes link back to loom2 (`loom2.clip`, `loom2.shot`, `loom2.version`, `loom2.node`) | the bench, unchanged underneath (03 §11) |
| **Assemble** | `Cuts.assemble` (U7b): the route's shots onto V1, the author's edits kept; it **swapped** a shot's newer final in place by itself | Q13: a strip is a fixed copy — the swap becomes the author's |
| **Changed · Update** | `assemble.laneChanges` (D125 S13): a lane clip whose shot has a newer *approved take* (its final version, else its current) shows *changed · Update*; *Update every changed clip* | the same badge and commands, on a strip's newer *output* |
| **The Shots bin** | `episode/bin.ts` (D90): one row per shot — its final version's clip, else its current one | Q14: one row per output, by state |
| **A shot's states** | the version's animatic (C3), its Draft and Post graphs' outputs (K3, K4), its assembled finals (`Final.clip_id`), the clip it uses, *Mark final ✓* (`ShotVersion.state`) | the three states a strip is made from |
| **Groups** | a `group` node holding a graph (K2a), packed from a selection (K3c); the starters are built in code (`nodegraph/starters.py`, K3d) | a group saved to the Library and dropped into a graph as a copy (Q4) |
| **The street** | the set builder's fitted `street` kind (D143: road, pavements, fronts, far end), its facade and ground Fills (D170, D172), the kerb drawn closed (D209); E74–E76's rows of shop fronts | Q9: a starter scene of blocks (§4) |

## 2. K8a: movie strips (D214)

- **A shot's outputs, by state** (`strips.py`, `GET /story/shots/outputs`): **final** — the version marked final ✓, its assembled final else the
  clip it fixed; **draft** — the current version's newest made clip (its Post graph's output, else its Draft graph's, else its latest assembled
  final, else the clip it uses); **animatic** — Record's clip (C3). Best first; each a different clip.
- **A strip is a fixed copy** (Q13). Its state is read, not stored: the output its clip is now, else *older* (a take no longer any output —
  re-recorded, remade). It is offered the shot's best output when that is another clip at least as high as its own state (an animatic strip
  the draft or the final; a draft strip the final; an older take whatever is best) — the badge *newer ‹state› · Update ▸*, *Update to the
  shot's newer output ▸*, *Update every strip with a newer output*. Nothing on the bench changes without the author.
- **Any state is a strip** (Q14): the Shots bin lists each output of each shot with its state; *Assemble* places a shot not on the cut yet at
  its best output, keeps the strips already there as they are and lists those with a newer output; a shot with nothing made is left out.
- *Update* keeps the clip's start and length; a newer output that is shorter ends with its media (K48, moved from Assemble).

## 3. K8b: the library's groups as copies (Q4)

- **Save to the Library…** on a group node's right-click: the group's graph is kept as a Library item of the project (`graphs/library/<id>.json`:
  its name, its ports, its nodes, a revision) — no takes, nothing of the shot it came from.
- **Add ▾ › From the Library** in Draft and Post lists them; one dropped in is a **copy**: a `group` node holding the item's graph and
  remembering its source (`Node.source`: the item and its revision). Changing the item changes no shot (Q4).
- **Copy again from the Library** on the copy's right-click replaces its graph with the item's as it is now (its wires kept by port name);
  the copy shows a dot when the item has moved on.
- K0's crowd group goes in the same way: its nodes grouped (*Group…*), *Save to the Library…*, then *Add ▾ › From the Library* in the next
  crowded shot — no code of its own.

## 4. K8c: built sets as blocks (Q9, Q15 → D215)

Q9 answered *yes*: the built street becomes a starter scene of blocks (04 §6.3: shop fronts as pictures on faces, the cobbles a tiling
picture; the *Animate figure* fix for a figure that enters late). The set builder (D143) is how a place gets its set from its picture — the K7d
rig used it for the second place — so what goes and what stays needs the author's word before code moves:

| | (a) the street as blocks beside the set builder (proposed) | (b) the set builder's kinds as blocks |
| --- | --- | --- |
| what changes | a starter scene of blocks (a road, two pavements, rows of fronts, a far end) with pictures on their faces, in the Library; the set builder stays; the street-only paths that blocks make general go | the room, corridor, street and ground become block arrangements the fit places; every place's set is rebuilt as blocks |
| risk | low: nothing a place has today moves | every built set in every project changes shape |

**Q15** answered 2026-12-03: **(b)** (the author: *"Go with option (b)"*) → **D215**. Every place's set becomes blocks; the design is §4.1, written before K8c's code.

### 4.1 The design (D215)

- **A block** (`PlaceSet.blocks`): an id, its part (floor, ceiling, wall, road, pavement, facade, end, backdrop), its box (the bottom centre,
  width × height × depth in metres, a turn about the vertical), and the side that faces into the space — that side **is a face** of today's
  kind, with the same id (`wall_back`, `road`, `pavement_left`, `backdrop_3` …). So a block's face is baked, filled, named and listed exactly
  as the face it replaces (D143, D170, D172): `faces`, their textures and materials need no change.
- **The kinds are arrangements**: `blocks_of(kind, sizes, parts)` lays a room's floor and ceiling slabs and four walls outside its space, a
  corridor's likewise, a street's road slab, two pavement blocks 0.12 m high (D209's kerb is the pavement block's own inner side and near
  end — no more drawn folds), two rows of fronts as thick blocks and the far end, an open ground's floor slab and its ring of backdrop
  blocks. The arrangement is one function on each side (`place_sets.blocks_of`, `placeSet.blocksOf`), the two kept in step by a shared
  fixture. Each arrangement's inner faces are where today's faces are, to the millimetre, so a bake for the old faces still fits.
- **The drawing**: every block drawn as a box — its inner side textured, its other sides the set's grey — so a camera outside sees solid
  walls and fronts instead of a doll's house; the bake, the picture view's outlines and the coverage read the inner sides as today's faces.
- **The fit** (`set_fit.py`) is unchanged: it reads a kind and its sizes from the picture; `place_set_from_fit` lays the blocks.
- **The migration**: a set without `blocks` of its own (every set made before D215, and every set until the author edits its blocks in
  K8d) is laid from its kind, sizes and parts whenever it is read — nothing is rewritten, so a size changed on the picture re-lays the
  blocks. Its faces keep their ids and textures, so no place loses its bake, its Fills or its materials. (As built in K8c: §7.)
- **What moves to the general parts**: the street's kerb (D209) is the pavement block's own side (drawn with its texture folded down, as
  before); the drawn-past ground (W55) stays a drawing past the floor's face, which keeps the face's frame (and its bake) as it was; a block
  can be moved, sized, added or removed in Clay like any object of the set (K8d), which is what makes Q9's street a starter arrangement of
  blocks with pictures on their faces rather than a kind.
- **Waves**: K8c — the block record, the arrangements, the drawing, the migration (no place changes look but its outside); K8d — blocks
  edited in Clay, the street as a starter arrangement in the Library, the *Animate figure* fix for a figure that enters late (04 §6.3), the
  street-only paths retired with their tests moved to the general parts.

### 4.2 The waves after K8c

- **K8d — blocks edited (K8d-1 ✓, §8); the street as an arrangement (K8d-2 ✓, §9).** In World's set builder (where the faces, bakes and Fills live): the set's blocks
  listed under its faces, each moved and sized by its fields, one added (a wall, a slab, a front) or removed — the first edit writes the
  set's own `blocks`, and a new block's inner side is a new face, baked and filled as any; *Lay from the kind again* drops the set's own.
  The street becomes a **starter arrangement** in the Library (a road, two pavements, rows of fronts, a far end — blocks, no picture),
  dropped on a place without a picture and painted by Fill; the street-only paths blocks make general go, their tests moved.
- **K8e — the late entrant ✓ (§10)** (04 §6.3; E76c): a figure that comes into view after a shot's first frame is performed from its first frame in
  view — its reference placed by that frame's pose, the batches over the frames from there, the layer empty before them. Its own decision
  first, and a rig on the GPU (E76c's two passers-by).

## 5. K8a as built (2026-12-03)

- **The record:** none new. A strip's state is `strips.state_of(outputs, clip)`; the cut keeps its links as before.
- **The server:**
  - `strips.py` — `outputs_of`, `state_of`, `newer`, `graph_output_clip` (a graph's output node's shown take, inside a group too).
  - `GET /story/shots/outputs` — every shot's outputs, each graph read once.
  - `Cuts.assemble` — no swap: kept strips are `kept` or `newer` (`AssembleReport.newer` replaces `updated`); placed shots at their best output.
  - `Cuts.replace` — K48's trim (a shorter output ends with its media).
  - `timelines.final_of` removed (its one caller was Assemble).
- **The screen** (Episode):
  - each shot strip on the cut has its state tag (FINAL, DRAFT, ANIMATIC, OLDER);
  - the badge *newer ‹state› · Update ▸*, its title naming both states;
  - the checklist's line *‹shot› has a newer output (its ‹state›) — Update ▸*;
  - the Shots bin lists one row per output with its state chip; its + and its drag stamp the strip with that output's version;
  - the Assemble sheet counts the shots with nothing made yet.
- **The outputs on the client** (`episode/outputs.ts`): `stateOf` / `newerOf` mirror `strips.py`; read on open and reloaded (debounced) on
  `graph.updated` and a shot's `story.changed`; nothing is read without a project.
- Tests:
  - offline: `test_k8a_strips.py` 3 (the states and their order, the newer rule with an older take, the route); `test_cuts_u7b.py`
    (Assemble keeps a strip and lists its newer output; *Update* plays it); `test_review_k.py` K48 on *Update*; `test_record_c3.py` (an
    animatic strip);
  - Vitest: `outputs.test.ts`, `assemble.test.ts` (best outputs; strips kept on Assemble again; newer from draft, animatic and an older
    take), `bin.test.ts` (one row per output);
  - e2e *movie strips*: a draft strip; a newer take marks it *older* with *newer draft · Update ▸*; *Assemble* again lists it and leaves the
    clip; *Update ▸* takes it; marked final, the strip and the Shots bin read *final*. Screenshot `k8a-strips.png`. The Flow and U7b scenarios
    read the new wording.

## 6. K8b as built (2026-12-03)

- **The record:** `nodegraph/library.py` — `LibraryGroup` (an id `lib_…`, a name, a revision, the group's own graph with nothing of a shot:
  `clean` drops every take and held take, inside its groups too; where it was saved from, as lineage), kept under `graphs/library/<id>.json`
  through fsio. `Node.source` (`NodeSource`: the item and the revision it was copied at) on a copy — not fingerprinted, so a copy makes what
  the group it is makes.
- **The routes:** `GET /graphs/library` (the items with their ports and size), `GET /graphs/library/{lid}`, `POST /graphs/library` (a group
  of a graph by its flat id; `item` replaces that item, its revision bumped), `DELETE /graphs/library/{lid}` (the copies stay as they are).
  Each broadcasts `graph.updated` with `event: library`, and the Draft and Post stores read the list again.
- **The screen** (Draft and Post):
  - a group's right-click and Inspector: *Save to the Library…* (named; the group becomes a copy of the new item) — a copy saves over its
    own item, and every other copy of it is then marked;
  - *Add ▾* lists *From the Library* (each item with its size); one picked is a copy — a group node holding the item's graph, its source set;
  - a copy's card shows *lib*, and *lib ●* when its item has a newer revision; *Copy again from the Library* (right-click, Inspector)
    replaces its graph with the item's, its wires kept by port name, the source's revision brought up; greyed, with why, once its item
    was taken out.
- Tests:
  - offline 1047 passed: `test_k8b_library.py` 3 (an item keeps nothing of the shot, saved again over itself, listed, taken out; a copy
    fingerprints as the group it is; the routes — not a group 422, a missing node 404, the list's ports, `/graphs/kinds` not shadowed);
  - e2e 112/112 alone: *the Library's groups as copies* (shot A's group saved — a copy of it now; shot B's Add ▾ › From the Library; A's group made
    wider and saved again, one item at revision 2; B's copy marked *lib ●*, *Copy again* takes the wider mask). Screenshot `k8b-library.png`.

## 7. K8c as built (2026-12-03)

- **The record:** `stages.py` `SetBlock` (an id — the face its inner side is —, a part, its bottom centre, its size, its turn, its inner side)
  and `PlaceSet.blocks` (`None`: laid from the kind; a set's own once edited, K8d). A set made before K8c reads with `None` and is written
  back as it was.
- **The layout** (`frontend/src/suites/stage/placeSet.ts`): `blocksOf` lays each kind's blocks — a room's and a corridor's floor and ceiling
  slabs (0.2 m) and four walls (0.2 m) outside the space; a street's road slab, its pavements 0.12 m high, its rows of fronts (1 m deep)
  and its far end; open ground's floor slab and twelve backdrop panels (0.5 m) turned to face the middle. `sideFrame` gives any side of a
  block as a face frame (its turn applied); `setFaces` is the blocks' inner sides — the faces the kinds gave before, to the micrometre for
  every kind and part (tested against the old layout), so the bake, the picture view, the coverage and the Fills read them unchanged.
- **The drawing:** `placeSet` draws every block whole — its inner side the face (textured, drawn past where W55 says), its other sides the
  set's grey (`userData.block`, `.side`); a pavement's kerb and near end are its texture folded down (D209, as before). From outside, a
  set is now solid: walls with their thickness, a ceiling slab, the fronts as blocks.
- Tests:
  - offline 1049 passed: `test_k8c_blocks.py` 2 (an old set reads with no blocks of its own and is written back as it was; a set's own blocks kept,
    a block with no size or an unknown side refused, a stage's set keeping them);
  - Vitest 882: `placeBlocks.test.ts` 2 (every kind, with parts on and off, sized as the fit sizes them, gives the faces it gave before;
    every side of a block looks out of it; a set's own blocks read and drawn whole); `placeSet.test.ts` — a room's drawn box now includes
    its walls and slabs;
  - e2e 112/112 alone: *a place's set* — the bench's set drawn 0.4 m taller than its room (its floor and ceiling slabs); its bake, its Fills and
    CW7's plate as before. Screenshot `cw6-bench.png`.

## 8. K8d-1 as built (2026-12-03): a set's blocks edited

- **The edits** (`frontend/src/suites/stage/setBlocks.ts`, pure): `ownBlocks` (the set's own, or a copy of the ones its kind lays — the first
  edit's start), `withBlock` (moved, sized, turned), `addBlock` (a wall, a slab whose top is a floor, a row of fronts — in the set's middle,
  its id the next free of its part, `wall_2`, so its inner side is a face filled as its part is: plain, from above, as an elevation),
  `withoutBlock` (the block and its face's record), `relaid` (the set's own dropped).
- **The record:** `PlaceSet.blocks` refuses two blocks with one id; the bake key takes a set's own blocks in (`setOverlay.bakeKey`), and
  only then, so a set baked before K8d keeps its key and is not baked again.
- **The screen** (World › Clay › Set, the set builder): *Blocks* under the faces — each block a row (its name and size; a click opens its
  fields: x, y, z, width, height, depth, turn °), *Add a block ▾* (a wall, a slab, a row of fronts), *Remove the block* on a row's right-click,
  *Lay from the kind again…* (asked). While the set keeps its own blocks, its kind, sizes, parts and the picture's drag handles are greyed
  (a ? says why). A new or moved block's face is baked by *Bake again ▶*, as after any change of the set; faces and blocks are named alike
  (*wall 2*, *fronts 3*). Commands `cast.place.block.add.wall|slab|front`, `cast.place.block.remove`, `cast.place.blocks.relay`.
- Tests:
  - offline 1050 passed: `test_k8c_blocks.py` (two blocks with one id refused, with the rest);
  - Vitest 885: `setBlocks.test.ts` 3 (the first edit copies the kind's blocks and moves only the one edited; added with the next free id,
    its face new; removed with its face; laid again; the bake key as before without own blocks, and changed with them);
  - e2e 113/113 alone: *a set's blocks* — a room baked as its kind laid it; *Add a block › a wall* makes the blocks its own (the kind's buttons
    greyed), *Bake again ▶* bakes *wall 2*; its width set to 2 m; removed from its row's right-click with its face; *Lay from the kind again*
    drops the own blocks. Screenshot `k8d-blocks.png`.

## 9. K8d-2 as built (2026-12-03): a starter laid from a kind (Q9)

- **Lay a starter ▾** in World's set builder, on a place with no set: *a street*, *a room*, *a corridor*, *open ground* (commands
  `cast.place.starter.<kind>`). The set is its kind's blocks at the kind's sizes — no picture, no source camera — and is **baked blank**
  (`setBake.bakeBlank`: each face a clear texture the size a picture's bake would give it and a coverage that saw nothing: seen 0, bad 1),
  so *Fill ▶* paints every face whole from its material's words (a front as an elevation, the ground from above — D170, D172), the place's
  words beside an unnamed face. Its blocks are moved, sized, added and removed as K8d-1's.
- *Bake again ▶* on a set with no picture bakes it blank (after a block was added, its new face). The bake route takes a set with no source
  (its bakes have no parent then). The readiness line asks a starter for no set picture.
- What Q9 named is met with no generator of its own: the street is the `street` kind's blocks laid as a starter, its fronts and cobbles painted
  by Fill; the bench and a scene take its own camera (the set has no picture's), as for any set without one.
- Not built here: the plate's set-picture paths (a picture set's things, its clean) assume a picture and stay with the picture-built sets —
  a starter has none to pick things on.
- Tests:
  - offline 1050 passed;
  - Vitest 885; the readiness tests as before (a place with no set still owes its picture);
  - e2e 114/114 alone: *a starter street* — a place with no picture lays *A street*: six faces baked blank (seen 0, bad 1), six block rows; *Fill ▶*
    fills all six (the fake engine's); *Bench ▶* opens Clay on it. Screenshot `k8d-starter.png`.

## 10. K8e as built (2026-12-03): the late entrant (D216)

- A figure layer is performed from its **first frame whole in view** (`finals.first_in_view`: nose, hips and ankles seen, at least 24 px,
  its feet in the frame) — `FinalLayer.start`. The reference is placed by that frame's pose; the batches are planned over the frames from
  there (`plan_batches(n, start)`, the guide read from it — the chain's offset); the finisher stitches them and puts blank grey frames before
  them (no picture, no matte); the matte check counts from there; a re-take from a batch keeps the layer's start.
- **D163's window rule judged from there** (found by the rig): a window is used when it gives the figure at least the frame's pixels on
  every frame — every frame of the shot, until now, so a passer-by the camera passed close by before he came in got none and was performed
  full frame, 60 px tall. `layer_window(kps, n, size)` judges from the first frame in view; the frames before hold its window. A run finds
  the window again when the rule's answer changed (a final made before it). The start is the first frame whole **in the frame**, then whole
  in its window — never earlier, when the held window would cut the figure at its edge.
- The Animate figure node (K3e) starts at its guide's first posed frame (`pose_start`), its batches from there, a blank before.
- Known: a figure that comes in across the frame's edge appears when it is whole (a few frames late) — the plate shows nothing of it before.
- Rig. On the K7d rig's copy of Followed (E76c's final, 161 frames, 848×480) — `engine/spikes/k8e_rig.py`, three runs, one GPU job at a time:

  | run | woman (in view at 91) | man (in view at 120–122) |
  | --- | --- | --- |
  | 1 — start only | start 91, full frame: placed and walking, 60 px tall; matte clean | start 122, full frame, 60 px tall: Wan drew a second, close man in the empty frame and the matte took him (strays 38 of 39, the retry no better) |
  | 2 — + the window judged from the start | start 88 (in the window), ×2.78: frames 88–90 cut by the window's edge (it is held from 91) | start 120, ×4.24: himself, walking, the paper under his arm; matte clean (cover ≥ 0.85) |
  | 3 — + the start never before the frame's | start 91, ×2.78: whole; matte clean (cover ≥ 0.77) | (run 2's) |

  Wan Animate 129 s (the woman, 73 frames, 8.8 GB) and 60 s (the man, 41 frames, 9.2 GB); a matte 35–43 s at 3 GB. Before (E76c): the
  woman the reference standing full frame, the man the reference reading his paper close up, on every frame.
- Seen on the way (not K8e's): the woman's matte leaves her shopping bags and the top of her bun out (Subject, BiRefNet) — her bags would
  go in the composite.
- Tests:
  - offline 1055 passed (`test_k8e_late_entrant.py`: the batches from the start, the first frame in view, a guide's first posed frame, the run
    placing by the start's pose and reading the guide from it, the window judged from the start, the start not before the frame's);
  - Vitest 885, e2e 114/114 alone (nothing on the client changed but the run's answer, `RunQueued.start`).
