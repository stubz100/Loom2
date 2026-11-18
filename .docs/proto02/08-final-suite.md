<!-- markdownlint-disable MD013 -->
# proto02 · 08 — the post-processing suite (Final): an evaluation, and the list

Written 2026-11-18 after D203: *Clay makes the shot's first video draft; Final is a separate post-processing suite on that video — EffectCraft-like,
keeping references to Clay — where every post step is a new layer that can be made invisible so the layers below render (the revert); shots are
not versioned.* The author: *"let's evaluate the postproc suite first, then create a list"*; *"the connection of the final/postproc flows with
clay should be investigated"*.

Sources: the code at `dbc71cd` (two read-throughs, the central claims checked by hand), a walk through Clay's Process and Final on a **copy** of
*Followed* (`F:\loom2-projects\_final-walk`, its own app state; nothing was run), screenshots in [08-shots/](08-shots/). `be/` =
`orchestrator/loom2/`, `fe/` = `frontend/src/`.

## 1. What Final is today

![Final](08-shots/03-final.jpg)

- **Where:** a mode of Clay (Scene · Process · **Final**) under the shot header, not a suite of its own (`fe/ui2/clay/ClayLayer.tsx`).
- **The screen:** the viewer and a timeline of layer bars; **everything else in one ≈ 370 px column** — the final picker (Final 1 · 2 · 3 *Open*),
  the layer stack (visibility, solo, lock, blend, track matte, parent), and inside the picked layer's card four tabs: **Properties** (anchor,
  position, scale, rotation, opacity with keys), **Masks**, **Effects** (21 tiles: Lumetri, curves, levels, blurs, sharpen, grain …),
  **Passes** (Clean up · Creative · Face · Lip-sync, *this layer* or *everything below*, then the takes: *Original* ✓ show, each take show / ×);
  then Voice and lip-sync, Output (made / delivered), *Render again ▶*, the owed work and *Mark the shot final ✓*.
- **The engine:** EffectCraft (the author's compositor) driven over MCP (`be/compositions.py`, `be/effectcraft.py`); the composition is a real
  `.ecproj` (`finals/<id>/comp.ecproj`), the render is `effectcraft-cli render` on the CPU, RIFE to the shot's rate.
- **What a final is:** a **frozen snapshot of the scene's renders** — the client renders every pass of every layer (plate depth / clay, each
  figure's pose / depth, props' beauty / depth, shadows) and the server **copies** them into `finals/<id>/`; the scene, the camera and the shot
  are referenced by id and by fingerprints (`stage_stamps`). A non-layered shot enters as one `footage` layer (*Compose the take ▶*), copied from
  the take, with no fingerprints at all.

| ![Passes](08-shots/05-final-passes.jpg) | ![Effects](08-shots/05-final-effects.jpg) |
| --- | --- |
| a layer's Passes: the scope, the four passes, the takes | a layer's Effects: the curated tiles |

## 2. Against D203

### 2.1 "A separate suite, EffectCraft-like"

| Expected of a compositor | Final today | |
| --- | --- | --- |
| a layer stack in the timeline, the properties of the picked layer beside the viewer | the stack and the properties share one narrow column; the timeline shows bars only (no keys, no in / out handles shown) | **S1** |
| add a layer: adjustment, solid, a duplicate, an imported clip or still | **none** — only voice lines can be added (`be/compositions.py:378-394`) | **S2** |
| effects with every parameter, keyable | 21 tiles, a few dials each, **no keys** on effects (`fe/suites/animate/Effects.tsx`) | **S3** |
| compare: before / after, wipe | *Before* = every effect off on one frame; no wipe, no layer-against-layer | **S4** |
| a history of the composition | undo only inside the live EffectCraft session; *Make the composition again* **drops every edit** (`compositions.py` `make`) | **S5** |
| its own place | a Clay mode; the shot's Process (Layered) holds half of the finishing (plate, performances, mattes, owed) | **S6** |
| a quick preview | the viewer renders on the CPU (the walk showed 3 % → 22 % while looking at frame 0) | **S7** |

**Earlier work.** EffectCraft was studied as the finishing engine in `.docs/proto01_animate/03` §5 (layers incl. solids and text, ≈ 20
effects, Pixel Motion, a keyer, healing patches, AI passes as "a new version of the layer's footage") → D111–D114; **Q24 was resolved as D114:
inside Animate** — option (a), *Finish in EffectCraft* (EffectCraft's own window on the same `.ecproj`, ≈ 2–3 days), was left for later and
**never built**. Built: AE1–AE4 (composition, viewer, timeline, effects, passes, processing layers), RS6a (Final for every shot). Not built:
solids, text, adjustment layers, Pixel Motion / Timewarp, the keyer, healing patches, *Finish in EffectCraft*.

### 2.2 "Every post step is a new layer you can hide" (the revert)

- **Already so:** the **processing layer** (*Passes › Everything below*): the pass renders the stack below, its result is imported as a new
  full-frame layer above that point; hidden, the live stack below renders — exactly D203's model (`be/finals.py:150-164`,
  `compositions.py:445-493`).
- **Not so:**
  - **R1** a processing layer's id is fixed per point (`proc_<layer>`, `be/engine/pipeline.py:722`): running a step again **replaces** it — no
    stack of steps, no two attempts side by side;
  - **R2** a pass on *this layer* is a **source swap**, not a layer (the take replaces the layer's footage; *Original* switches back,
    `compositions.py:349-375`) — revertable, but not a layer;
  - **R3** you cannot start a step from a processing layer (`routes/finals.py:1152`) — steps do not chain;
  - **R4** no add-layer verbs (S2) — colour, a LUT, a title cannot be a step;
  - **R5** destructive in place: re-performing a figure (`finals.py` `set_frames` removes `frames/`), matting again, a redraw, re-projecting the
    plate, the assembly rewriting `comp/` under the paths the `.ecproj` reads, *Make the composition again*.

### 2.3 "With Clay references" — how Final and Clay connect

- **Clay → Final is a copy.** The renders are copied; the scene is referenced by fingerprints per part (camera, set, each figure / prop).
- **What is noticed when Clay changes:** only in the shot graph (a plate or figure node "stale": *the camera moved*, *X moved or was
  re-keyed*, *X is gone*) and, in Process › Layered, *the skeleton changed* (`fe/suites/stage/finalShot.ts:201-208`). **Nothing re-runs.**
- **Not noticed (C1):** the shot's **length / range** changing; a **figure added** to the scene; the shadows and props without a profile; and
  every **from-take** final (no fingerprints — a new take of the shot goes unnoticed).
- **Mixed states (C2):** the plate re-projected later reads the scene *as it is now* (the new camera) while the passes stay the old ones.
- **The only fix for a camera, set or length change (C3)** is *Make the final shot…* again — a **new** final: the old one's takes, processing
  layers and composition edits stay behind on it. Shots therefore collect finals (Followed's shot 2: three; the Final mode opened *Final 2*
  while Process names *Final 3*) — against "shots are not versioned".
- **Final → Clay (C4):** once — *Apply from the playhead* writes skeleton keys into the scene; otherwise Final writes only the shot's takes and
  clip.
- **Two truths (C5):** `final.json` (footage, takes, processing) and `comp.ecproj` (every edit), joined by `comp.json`'s id maps and `sync` calls.

### 2.4 Size and rate

The scene says 1920×1080 at 24 fps; the final is **848×480 at 16 fps** (Wan Animate's Draft), delivered at 24 by RIFE; the render scales
down only (full · half · third · quarter). Nothing in the suite makes the picture bigger or finer (Z1).

## 3. What the suite should become (proposal, for the author)

**Post** — its own suite on the top rail (World · Clay · **Post** · Shots · Episode · Bin), opened on a shot, EffectCraft-shaped:

1. **The layout of a compositor:** viewer centre; **layer stack and timeline** below it (in / out, keys); **the inspector** of the picked layer
   on the right (properties, masks, effects with every parameter, keys); a narrow left column for the shot's steps (S1, S3, S6).
2. **The Clay draft is the bottom layer(s)**: the take (or the layered build: plate, figures, shadows) with its **Clay references** kept —
   depth, pose, mattes, windows, head boxes — so steps can use them, and a notice when the scene behind them changed (length, a figure added,
   the camera …) with *Bring the new draft in* — which **replaces the bottom layers and keeps every step above** (C1–C3), never a new final.
3. **Every post step is a layer**, added on top (or over a chosen range of layers), hideable, several attempts side by side, a step able to
   start from another step (R1–R3): Face, Lip-sync, Clean up, Creative, **Detail (DFR, E70)**, Repair (VACE), Colour (an adjustment layer or a
   LUT), Grain, Frame rate, Titles — plus adjustment / solid / clip / still layers by hand (S2).
4. **Compare:** any layer against the stack without it (wipe, side by side, difference) (S4).
5. **One truth:** the suite's project is the `.ecproj`; loom2's records point into it (C5); a snapshot of the project before every rebuild,
   restorable (S5).
6. **Render** makes the shot's clip; Episode lays what the shot's Post renders (07 F3/F4). No versions — one Post per shot, copyable to other
   shots (D203).

**Two ways to get there** (the author's choice):

- **(a) Grow Final inside loom2** into §3's layout (React panels over the same EffectCraft session) — the AI steps, the Clay references and the
  queue stay native; the most work in loom2.
- **(b) Post = EffectCraft's own window** (Q24's option a, *Finish in EffectCraft*), loom2 adding its steps as layers over MCP and watching the
  `.ecproj` — EffectCraft's full editor at once, but two apps, and the steps' forms and the Clay notices live in loom2 beside it.

My recommendation is **(a)**: the steps are AI jobs with run forms (G2) and Clay references, which want loom2's panels and queue; EffectCraft
stays the engine underneath.

## 4. The list — post steps, with what is known about each

| Step | Model / tool | Measured | Status | Notes |
| --- | --- | --- | --- | --- |
| **Detail ×2** (DFR on the take) | LTX-2.5 + the pixel IC-LoRA, stage 2 | E70: 53–116 s, < 10 GB, drift 4–6 levels, Wan edges 370 → 606 | spike done | generative: can change small details (a collar) — a layer to compare |
| **Repair** — paint a thing out, widen | Wan 2.2 Fun VACE | E68f: 199–220 s, the rest of the take within 3.6–4.9 levels | spike done | F9 in 07 |
| **Face** | Wan Animate on the head crop | E45 / AE4c, built | built (figures only) | footage layers have none (07 F5) |
| **Lip-sync** | S2V head / LatentSync 1.5 | E29 / AE4d, built | built (figures only) | as Face |
| **Clean up** | Wan 2.2 low-noise v2v, 0.1 | AE4b, built | built | |
| **Creative** | LTX-2.3 IC-LoRA on depth | AE4b, built | built (needs depth) | fails on footage (07 F5) |
| **Colour** — grade, LUT, match to a shot | EffectCraft (Lumetri …) / Episode's grade | — | per layer only | wants an adjustment layer (S2) |
| **Frame rate** | RIFE | built (render, assembly) | built | |
| **Upscale (cheap)** | SeedVR2 3B clip path | 18 min (D153) | not offered | DFR's detail does more in a minute |
| **Grain, sharpen, blur** | EffectCraft effects | built | built | parameters partly hidden (S3) |
| **Sound** of the take (H3) | — | — | lost in the render | 07 F11 |
| **Titles / text** | EffectCraft text layers | — | not built | |

## 5. Questions for the author

1. **Post as its own suite on the top rail** (§3), opened on a shot — or Final kept as Clay's third mode, re-laid out?
2. **(a) inside loom2 or (b) EffectCraft's own window?**
3. **The Clay draft as the bottom layers, refreshed in place** when the scene changes (steps above kept) — is that the "Clay reference" you
   mean, or should Post also be able to send a fix back into the scene (as *Apply from the playhead* does today)?
4. **Which steps first** from §4 — my order would be: the layout and steps-as-layers, then Detail (DFR), Repair, Face / Lip-sync on any take,
   Colour.
5. The Layered making (plate, performances, mattes, owed) stays in Clay › Process — agreed?
