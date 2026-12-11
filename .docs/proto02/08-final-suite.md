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

## 6. The author's answers (2026-11-18 16:31) → D204

1. **Post as its own suite** on the top rail — yes.
2. **Inside loom2** (a) — EffectCraft stays the engine underneath.
3. **One-way:** *"post should not make changes to clay - but clay changes should be update in post"* — Post never writes into the scene; a
   change in Clay reaches Post (§7.3).
4. **The order** — the layout and steps-as-layers, then Detail (DFR), Repair (VACE), Face / Lip-sync on any take, Colour.
5. Asked to be explained → §7.

## 7. Where Clay ends and Post begins (Q5 expanded)

**The line:** Clay owns everything that **reads the scene** — the camera, the set, the figures and their animation, the timing — and ends with
the shot's **draft**. Post owns everything that works on the **draft's pixels** (with Clay's references — depth, pose, mattes, head boxes — read,
never written). With D204's one-way flow that line is also the direction: Clay → Post, never back.

### 7.1 What stays in Clay › Process (making the draft)

| Today in Process | Why it is Clay's |
| --- | --- |
| **The route** — From the still · One pass · Speaking · Layered | how the scene becomes video |
| **The still** (the start picture) and **Generate** (the takes) | made from the scene's camera and figures |
| **The shot's take** — *Use as the shot's clip* (the Takes list made the shot's own, F6) | picking the take *is* picking the draft |
| **Layered:** splitting the scene into layers and rendering their passes (depth, pose, beauty, shadows) | the scene rendered |
| **The plate** (picture, set, generated, projected, …) | the set and the camera |
| **Each figure performed** (Wan Animate in its window), a re-take, FaceSim | the figure's animation |
| **The skeleton changed** — *Re-render with the new skeleton*, *Apply from the playhead* | a scene change, made in the scene |
| **Mattes, windows, head boxes** | where the figures are in the frame — the references Post reads |
| **The assembly** (plate + figures over their mattes + shadows + props → one clip) | the author's "Clay should be the place to assemble the first video draft" — the Layered draft |

### 7.2 What moves to Post

| Today | In Post |
| --- | --- |
| Clay › Final, the whole composition (layers, properties, masks, effects, the four passes, voice lines, Output, Render) | the suite itself |
| **Face pass and lip-sync** — today *owed* after a performance (D164) in Process's list | Post steps on **any** draft (F5); when a Layered draft arrives with faces owed, Post adds them as steps waiting to run — D164's convenience kept |
| *Make the composition (again)* | gone — Post builds its bottom layers from the draft itself and refreshes them (§7.3) |
| *Mark the shot final ✓* | Post's: the shot's rendered clip is the shot's clip (F3, F4) |

**Gone:** *Make the final shot…* making a new final every time the camera changes (C3) — the shot has **one** layered build, rebuilt in place;
the header's **Version ▾** (D203); Final as a third Clay mode.

### 7.3 A Clay change reaching Post

- **The draft is the bottom of Post's stack:** for a take, one footage layer; for a Layered shot, the plate, each figure over its matte, the
  shadows, the props (so a step can work on one figure) — each with its Clay references.
- **When the draft changes** (a new take used, a figure re-performed, the plate made again, the length, a figure added, the camera), Post
  **replaces the bottom layers in place**: the composition's edits on them (transforms, masks, effects) and every step above stay.
- **Steps made on the old draft are marked _stale_** (their pixels came from the old frames) — kept, shown or hidden as they were, with
  *Run again ▶* each and *Run the stale steps ▶* through the queue; never deleted, never re-run on their own (they cost GPU minutes).
- **A step's range follows the draft:** a longer draft leaves the new frames uncovered by the old steps until they run again (shown on the
  timeline).

### 7.4 The build, proposed (waves PO0–PO6)

| Wave | What | Fixes |
| --- | --- | --- |
| **PO0** ✓ 18:42 | **Post on the top rail**, opened on a shot: the compositor layout (viewer · stack + timeline · inspector · the steps column); Final's composition moved in; Clay keeps Scene · Process | S1, S6 |
| **PO1** ✓ (a–b 19:30, c 21:59) | **One Post per shot from the draft**: the bottom layers built from the take or the Layered build, refreshed in place, stale steps marked; one layered build per shot (no new final per camera change); the shot's takes list; versions retired | C1–C3, C5, F6, D203 |
| **PO2** ✓ (a–b 05:48, c–d 06:13) | **Steps as layers**: every step a new layer (several attempts, hide, chain one from another); add a layer by hand (adjustment, solid, clip / still, duplicate); compare (wipe, side by side, difference); a snapshot before every rebuild | R1–R5, S2, S4, S5 |
| **PO3** ✓ 13:23 | **Detail** — DFR's stage 2 on the draft (E70) | D202, Z1 |
| **PO4** a ✓ 14:39, b ✓ 2026-12-11 | **Repair** — VACE paint-out / widen (E68f) | F9 |
| **PO5** b ✓ 19:05 (Face; c: Lip-sync next) | **Face / Lip-sync on any draft** (footage layers too; D164's owed steps) | F5 |
| **PO6** ✓ 13:50 | **Colour** — the adjustment layer's grade, a LUT, match to another shot | F10 |

### 7.5 PO0 built (2026-11-18 18:42)

| ![Post](08-shots/po0-02-layer.jpg) | ![Clay › Process](08-shots/po0-04-clay-process.jpg) |
| --- | --- |
| Post on *Followed*'s shot 2: the column (Draft — its finals —, Voice, Output, Render), the composition's verbs over the viewer, the timeline as the stack (switches on each lane), the Inspector on *Nora · matte* | Clay keeps Scene · Process, *Post ▸* beside them and in the foot |

Still as before (PO1's work): the shot's three finals listed under Draft, *Make the composition again*, the passes as source swaps.

### 7.6 PO1a–b built (2026-11-18 19:30)

- **PO1a — a take's Post takes the shot's new take in place.** When Clay's take in use is newer than the Post's draft (and is no render of
  the Post), Post › Draft says so with *Bring the new take in ▶* (`POST /finals/{fid}/draft`): the same final, its footage frames replaced
  (written beside, swapped), its size, rate and length the new take's; the composition's `comp.settings` follow (the frame resized about its
  centre), the footage item re-pointed (`replaceFootage` keeps its masks, effects, keys), the layer stretched over the new length, the
  session reopened (the frames share their path). The pass takes made on the old frames are retired as D164 does (kept, *stale*, the layer
  showing its own frames); a processing layer over it reads stale (its signature now counts `draft_rev`; at 0 the old signatures stand).
- **PO1b — the layered build is made again in place.** *Make the layers again…* (Clay › Process, the Final shot card) renders the passes
  and posts them to `POST /finals/{fid}/rebuild`: the same final; a layer whose part of the scene kept its RC1 stamp keeps everything it
  was made with (a figure's performance and matte, the plate's frames); a changed figure takes its new passes and owes its performance (its
  takes retired); a layer gone from the scene goes; a new one comes; the shadows are drawn again; the assembly is owed. Once assembled, Post ›
  Draft offers *Bring the new build in ▶*: each layer's footage re-pointed (its edits kept), a moved figure nudged by the change of her
  contact offset (the author's own move kept), a new figure added over her matte in the assembly's order, a gone layer taken out.
- **Owed (PO1c):** the shot's own takes list in Process (F6), the shot versions retired (D203), and the shot's older finals (a shot that
  collected several before PO1 keeps them listed under Draft).

### 7.7 PO1c built (2026-11-18 21:59, D205)

- **The shot's takes (F6).** Clay › Process › Takes lists the shot's own takes — the clips its version recorded (and the clip in use, should
  an old record lack it), newest first, a render of the Post named as one — not every clip of the project. The one in use is marked *in use*;
  *Use* on another makes it the shot's clip, and Post › Draft offers to bring it in. A row plays the take with its details under it; its
  right-click has the clip verbs (*Show in the Bin* among them).
- **Versions retired (D205).** No version picker in Clay's shot header, no *New version* anywhere (the command is gone; the Shots board's menu,
  the legacy Story panel); the shot shows *final* when it is marked (in Post). Shots' ledger header drops the version id; its final row opens
  the shot in Post; the Flow inspector's *current* / *versions* go (its heading *The shot · open*). The records keep their `versions`; a shot with older ones keeps them, their takes in the Bin.
- **Older finals.** Post › Draft shows the shot's Post — the newest final for the version in use with a composition (else the newest) — and,
  folded, *older finals (n)*: those made before PO1 or for a retired version, each openable and removable (asks first; the folder goes, a
  clip it rendered stays). Followed's shot 2 shows its Post and two older finals.
- Screenshots on the walk copy: `08-shots/po1c-01-clay-takes.jpg`, `po1c-02-post-older.jpg`, `po1c-03-shots-header.jpg`.

### 7.8 PO2a–b built (2026-11-19 05:48)

- **PO2a — every step a layer of its own (R1, R3).** A pass over everything below writes a new step each run (`FinalStore.next_processing_id`:
  the first on a layer keeps `proc_<layer>`, every other a fresh id) — never over an earlier one. The new step lands above the earlier
  attempts at the same point, named *#2*, *#3*; the earlier ones are kept and switched off (their eye brings them back — the revert is a
  layer's eye). A step can start from another step: pick a step's lane, the Inspector shows the step and, under it, *A next step from here*
  (over that step and everything below it, a new layer above). *Run again* is a new attempt. Removing a step leaves the others.
- **R2 stays a take, by design.** A pass on one layer's own frames (Face, Lip-sync, Clean up on a figure or the plate) remains a take beside
  the layer's *Original* — several attempts side by side, the original one click away — because a figure's take must stay under her matte
  and her parent. Steps over the whole picture are layers.
- **PO2b — layers by hand (S2, R4).** *Add layer ▾* on the strip (and *Add above ▸* on a lane's menu): an adjustment layer, a solid (five
  colours or #rrggbb), a still or a clip of the Bin (the newest ten of each, by name — or dragged from the Bin onto the viewer), a duplicate
  of the picked layer; right above the picked layer (the top when none), picked once made. Bin files are copied under the final's `added/`
  (the project moves as one). Not the draft's: bringing a new draft in leaves them where they are (tested).
- EffectCraft 0.12 checked: `layer.newAdjustment`, `layer.newSolid` (`#hex`), `edit.duplicate` (a list of ids, each copy above its
  original), `layer.addItem`'s `index` (1-based, above the layer there); the fake engine learned them.

### 7.9 PO2c–d built (2026-11-19 06:13)

- **PO2c — compare (S4).** Beside *Before* in the transport: *Wipe*, *Side by side*, *Difference* — the picture against the same frame
  without the picked layer (`GET …/composition/frame?without=<layer>`: its video off for that frame only, undone; nothing saved). The wipe's
  line is dragged (with the layer left, without right); side by side shows both; the difference is black where the layer changes nothing.
  The other picture follows the playhead at rest, the picked layer and each edit. Again: off.
- **PO2d — snapshots (S5).** The composition (its project and record) is kept under `snapshots/<id>/` before every rebuild — a new draft
  brought in, the layered build brought in, the composition made again, a restore — and by hand (*Keep a snapshot*); the last 20. Post's
  column has a *Snapshots* section: each with why, when, its revision and its layer count, *Restore…* (asks; the one there now kept first, so a
  restore is undone by restoring that one; the revision moves on; steps made or dropped since come back in line with the final's record).
  A snapshot keeps the edits, not the frames: the footage stays as it is now.
- Screenshots on the walk copy (Followed, shot 2, Nora picked): `08-shots/po2-01-wipe.jpg`, `po2-02-side.jpg`, `po2-03-diff.jpg`,
  `po2-04-add-layer.jpg`, `po2-05-snapshots.jpg` (an adjustment layer added and a snapshot kept on the copy). No GPU job was run: the steps
  over the stack (PO2a) are checked in the e2e.

### 7.10 PO3 built — Detail (D206, 2026-11-19 13:23)

- **What it is.** *Detail* in Passes › Everything below: LTX-2.5's DFR detail stage (E70) over the picture from the picked layer down — the
  stack rendered at the Post's size, halved as the pixel IC-LoRA's reference, ×2, 3 steps at 0.5 — a step of its own (PO2a: run again =
  another attempt, chainable, hideable). The form says the size it runs at and the time (*1216×704 — the Post grows from 848×480 first ·
  about 145 s*).
- **The Post grows (D206).** The first Detail makes the Post the detail size (≈ 0.9 MP, multiples of 64, the draft covering it — 848×480 →
  1216×704), every unparented layer scaled with it about the centre (positions and scales, their keys; EffectCraft's `comp.settings` moves
  them with the centre, `_scale_layers` scales them), a snapshot kept first. Hidden, the step shows the grown draft. A new draft keeps the
  Post's size and scales the draft's layers to cover it again; a restore keeps the draft's length and the Post's size (a fault the e2e
  caught in PO2d's restore, fixed). The render follows: 1216×704.
- **LTX-2.5 in the product.** `specs/ltx25.toml` (not an image-to-video model of the panels), six roster entries (the bf16 transformer, the
  Gemma-4 12B encoder, both VAEs, the latent ×2 upscaler in `latent_upscale_models`, the pixel IC-LoRA), `full` only; `/capabilities`'
  `layer_passes.detail` (model, words, px, frames, seconds a frame).
- **Rig (the walk copy of Followed, shot 2: the layered build, 161 frames at 16 fps, 848×480).** Cold 238 s (the engine started, the
  40 GB transformer and the 25 GB encoder loaded), VRAM peak 9.35 GB; warm 142 s, 6.96 GB; no fault. The composite equals the step's frames
  (aligned in place and time). Detail roughly doubles the edges (879 → 1433) but drifts more than E70's single takes: 18–27 grey levels at
  the draft's size after the first frame (6 at frame 0), ≈ 6 levels darker overall, and it **changes small faces** (Nora's at a distance, the
  woman in red's) — generative, as E70 warned. A step to compare and hide; the Face pass on a figure is the tool for faces.
- **Left open.** A hand layer (PO2b) cannot be a step's point yet (a step starts from a draft layer or another step); the colour drift wants
  a look (a tone match to the draft could be a switch on the step); the first run's record carries the form's strength (0.1), later ones the
  IC-LoRA's 0.5.
- Screenshots: `08-shots/po3-01-detail-wipe.jpg` (Detail #2 left, the grown draft right), `po3-02-detail-crops.jpg` (100 % crops: without /
  with), `po3-03-detail-side.jpg`, `po3-04-detail-form.jpg`.

### 7.11 PO4a built — Repair (D207, 2026-11-19 14:39)

- **What it is.** *Repair* in Passes › Everything below: draw the area on the frame (*Draw the area*, a dashed box over the picture), say
  what is there instead, run. Wan 2.2 Fun VACE (E68f) paints the area over the picture from the picked layer down: the stack below scaled to
  ≈ 0.4 MP, the area grey in the control video and masked, the T2V Lightning pair at 2 + 2. A long shot runs in pieces of 81 frames inside one
  graph, each led in by the last 9 repaired frames of the one before (VACE keeps unmasked control frames), joined without the overlap. The
  finisher puts only the area — feathered — back over the stack below at the Post's size: everything outside it is the picture as it was.
- **Rig (the walk copy of Followed, shot 2: 161 frames at 1216×704 → 3 pieces at 832×480; the shop signs top right, "plain walls, no
  signs").** Cold 494 s (the engine started, the two 16.5 GB experts loaded), VRAM peak 9.1 GB, no fault. Outside the area: **0.0 levels**
  at every frame measured (exactly the picture below); inside 26–55. The big lettered sign at 4.5 s and the awning's lettering at 9.5 s are
  gone (an awning, a plain fascia); at the very start some lettering stays, garbled. The pieces join without a visible seam.
- **A still box.** The area does not follow the picture: on a moving camera (Followed's shot dollies far) it covers different things over the
  shot, and Repair repaints whatever passes through it. Right for a locked or slow shot (E68f's case); a moving area would follow a tracked
  mask (EffectCraft's tracker, D116) — not built.
- **Fixed on the way.** Steps of another kind at the same point no longer count as earlier attempts: a Repair started where Detail steps sit
  lands on top of them all and leaves their switches as they were (PO2a counted any step there and switched them off); the form's hint names
  only the same step's attempt.
- **Owed: PO4b (widen, U6).** E68f widened a take 832 → 1120 px; in Post that changes the shot's frame (its format against the movie's) — the
  author's call: to the project's format, by how much, which sides.
- Screenshots: `08-shots/po4-01-repair-wipe.jpg`, `po4-02-repair-crops.jpg` (the corner at 0 / 4.5 / 9.5 s, without · with),
  `po4-03-repair-form.jpg`.

### 7.12 PO5b built — Face over everything below on a person picked (D208, 2026-11-19 19:05)

- **What it is.** *Face* in Passes › Everything below: *Pick the person*, a click on their head on the frame (a ring and the frame number
  mark it), and optionally a picture of the character dropped from the Bin onto *face from* (else their own face at the pick). The run is
  a chain: the **read** (the stack below rendered, SDPose wholebody with RT-DETR over every frame in one batch — E71's graph — and the
  picture's own read beside it), then Wan Animate on the head crop in 77-frame batches, as on a character layer. The person is followed from
  the click both ways, the nearest head each frame (a far head or a miss keeps the last pose); the reference head is the picture's widest
  face. The heads go back over the stack below under their own silhouette, pulled in and feathered; outside it the picture is untouched.
  The step lands on top (`proc_<the take's hex>`) and keeps its person and picture, so *Run again* repeats it.
- **Rig (the walk copy of Followed, shot 2: 161 frames, the Post at 1216×704; Nora picked at frame 0, her hero picture as the face).** Read
  256 s cold (incl. the CPU render of the stack below) at 2.9 GB — Nora followed in 161 of 161 frames with up to 6 people found, her head box
  88–155 px; three head batches 258 + 211 + 71 s at 8.9–9.1 GB; **796 s in all, no fault**. Outside the head box **0 levels** at every frame
  measured (1 at one frame); the face is Nora's from her picture, sharper, held over the walk.
- **Fixed on the rig.** The first run pasted the head under a hair-thin grown margin (the character layer's paste, where the layer's matte
  then trims the edge): over everything below no matte trims, and the render's shaded rim came in as a light-and-dark outline round the head.
  The paste below now pulls the silhouette in by 3 % of the box and feathers it (`heads.BELOW_GROW`); the second run shows no rim. The first
  attempt stays in the stack, switched off.
- **What remains.** Where the new head is narrower than the old one, the old hair's edge can show faintly beside it (frame 60) — on a
  character layer the matte cuts it; here there is nothing to cut with. The scarf in the crop is redrawn too. Not measured: a person who
  leaves and comes back, two people crossing (the follow keeps the last pose while the nearest head is far).
- **Next: PO5c** — Lip-sync over everything below on the person picked (the lines attached to the step's point). Screenshots:
  `08-shots/po5-01-face-frame.jpg` (the frame at 60 with the changed box), `po5-02-face-crops.jpg` (frames 0 / 60 / 120 / 155, without · with),
  `po5-03-face-form.jpg` (the form, the ring on Nora, the Face step on top of the stack).

### 7.13 PO5c — the plan (2026-12-04, after proto03's K4)

**What changed since PO5b.** Post became a graph (proto03 K4, D210): Face over everything below is both a step of the composition (the column's
*Passes › Everything below*) and a node of the Post graph (*A pass over frames*, K4c-2). Lip-sync was kept out of both until now (`LayerPass`
refuses it over frames and over everything below; *Make it a graph* leaves a Lip-sync take a layer). PO5c lets it in — the same chain as
Face below (D208: the read, the person followed from the click, the head batches on Wan Animate), with the lines' talking heads (AE4d: an S2V
head per line window as Animate's face video, or the mouth redrawn by the lip-sync model) — still **experimental** (D88: English, a window
≤ 4.8 s, S2V's 520–999 s a line measured in E18).

**Where the lines come from is the question.** A line's timing lives in two places today:

- **the composition's lanes** — *Lay the lines* puts each voiced line on a lane, and the author moves it there (that is where a mouth is
  matched to a cut); a line is attached to a figure's layer on a layered build, to nothing on a take or a graph's final;
- **Clay's Lines lane** (RS4b) — derived, not stored: the shot's lines one after another from the shot's start, each as long as its voice.

The column step sees the composition; a Post-graph node does not (the composition is written *from* the graph, K4d, its lines kept beside).

| | Lines of the step | Timing | Moves with a line moved on its lane |
| --- | --- | --- | --- |
| **(a) the column step only** | the composition's laid lines of one speaker, picked on the step (default: the character whose picture is the face) | the lanes | yes |
| **(b) the column step, and a node reading Clay's lines** | the shot's lines of one speaker | Clay's derived places | no — the node's mouth drifts when the line is moved in Post |
| **(c) the column step, and the composition's line places written back to the shot** (a line keeps its place, Clay's lane shows it) | one speaker's | one truth, stored on the shot | yes, both |

**Recommended: (a) now, (c) later if the graph needs it.** (a) is PO5b's chain plus the windows, and it is where a mouth is timed against a
cut. (b) gives the graph a Lip-sync that silently disagrees with the cut. (c) is the right shape for the graph but moves the lines' timing
into the shot's record (a decision of its own: Clay's lane stops being derived).

**The waves (on (a)).**

- **PO5c-1 · the step.** *Lip-sync* beside *Face* in *Everything below*: *Pick the person* (as Face), *the lines of* — the speakers whose lines
  are laid (default as above), *face from* (as Face), *mouth* (the talking head, or the lip-sync model — AE4d's switch). The read (D208) plus
  the windows of that speaker's laid lines (`heads.windows`, their audio cut from the lines' files); a `face_video` step per window (S2V),
  then the head batches with the composed face video, then the mouth step when chosen; the paste as Face below. `LayerPass` allows Lip-sync
  over everything below (a pick and a speaker required); over frames stays refused (the node: (c)). *Run again* repeats it; the step keeps
  its person, speaker and picture.
- **PO5c-2 · the rig** (one GPU job at a time): the walk copy of *Followed*, shot 2 — a line voiced for Nora (Kokoro, the CPU), laid, Nora
  picked; the read, one window's talking head, the head batches; times, VRAM, a sheet (frames in and out of the line's window: the mouth
  moves inside it, the head is Nora's outside it), outside the head box 0 levels.

**Asked:** RQ-L1 — (a), (b) or (c).

**Answered 2026-12-04 → D218: (b).** The column step reads the composition's laid lines of a speaker; a Post-graph node reads the shot's lines
of that speaker at Clay's derived places and says it does not follow a line moved in Post. Both hand the chain the same thing — the lines as
audio files at times on the frames (`LayerPass.lines`) — so the pipeline does not care where they came from. The waves: **PO5c-1** the step,
**PO5c-2** the node, **PO5c-3** the rig.

### 7.14 PO5c-1 — as built (2026-12-08)

*Lip-sync* sits beside *Face* in *Passes › Everything below*. It is off until a line with its speaker is laid on the lanes. Its tooltip says
so ("none is laid yet").

- **The form.** It has the person and *face from* (Face's own fields), then *the lines of*, then *mouth*. *The lines of* is a select of the
  speakers whose lines are laid, each named from its line's lane ("Mara · 1 line"). With one speaker, the select shows them; with several,
  "pick the speaker". *Mouth* is AE4d's switch: the talking head, or the lip-sync model. What the select shows is what is sent
  (`speakerFor`): a speaker no longer laid is not sent.
- **The route.** `laid_lines` reads `CompositionStore.audio_timing` and keeps the lines of that speaker. They are sent as `LayerPass.lines`
  (`LineAt`: the audio path inside the project, `t_in` / `t_out` on the frames, `start` in the file, the text). With no speaker given,
  the route takes the only one, and refuses when there are several or none. The talking head needs S2V, and the model needs its venv
  (`lipsync_available`).
- **The recipe.** `LayerPass` allows Lip-sync below only with a pick and lines. Its line paths must be inside the project, and `lines` and
  `speaker` are refused anywhere else. Over frames, it still needs a person picked; the node is PO5c-2.
- **The chain.** The read (D208) writes the plan, then `lipsync_windows` cuts each window's audio into `work/line_<k>.wav`.
  - With the talking head: a `face_video` step per window (S2V), then the head batches with the composed face video, then the paste below.
  - With the model: the windows are checked but not rendered. The heads are rendered calm, then `run_mouth` runs with the step's own
    folders (`face_dirs`) and the step's lines, and `finish_face_below` pastes the result.
  - The processing step keeps `preset`, `speaker` and `mouth`. *Run again* repeats all three with the lines where they are laid now. The
    lane is named *Lip-sync*.
- **Voice and lip-sync.** When the laid lines sit on no character layer (a take, a graph's final), the section says *On no character layer ·
  Lip-sync over everything below*, with a ? that explains it.
- **Tests.** `test_post_lipsync_po5c.py` covers the recipe, the windows and the laid lines, and runs the chain on the fake engine for both
  mouths. The e2e scenario *Lip-sync over everything below (PO5c-1)* lays a voiced line through the API, picks the person, runs the chain
  (read → talking head → head), and checks that the step keeps its speaker.
- **Not measured yet:** the card (PO5c-3). Screenshots: `08-shots/po5c-01-lipsync-form.jpg` (the form, Mara's line on its lane, the ring
  at frame 0) and `po5c-02-lipsync-step.jpg` (after the run: *Processed · Lip-sync* above the take, on the fake engine).

### 7.15 PO5c-2 — as built (2026-12-08): Lip-sync as a node of the Post graph

*A pass over frames* now has **Lip-sync**. It has Face's person and picture, plus two settings of its own: **the lines of** (a character's
name; blank means the only speaker with a voiced line) and **mouth** (Passes' switch). Its ? says where the lines come from: the shot's own,
at Clay's places, and it does not follow a line moved on Post's lanes. The composition's Lip-sync step (§7.14) is the one that follows those.

- **Clay's places** (`shot_lines.py`). `clay_places` is Clay's Lines lane rule (`tracks.ts` `lineSpans`, checked against its own test case):
  - the shot's lines are laid one after another from the shot's first frame;
  - each is as long as its voice (an unvoiced line takes the length of its words at 2.6 a second);
  - six frames of breath separate them, at the scene's rate, rounded as JavaScript rounds.
  
  `speaker_lines` keeps the speaker's voiced lines, sent as `LayerPass.lines` (the field the column step fills). A line not voiced yet is
  left out.
- **Its shot.** The node finds its shot through its graph: the version whose Post (or draft) graph it is. A graph of no shot is refused by
  name. The lines' lengths and files are read from the Bin through the backend.
- **The fingerprint sees the lines.** The pass node has a salt: for Lip-sync it is the shot's lines (order, words, speakers, voices) and the
  scene's rate; for the other presets it is empty, so their fingerprints are unchanged. A line voiced again, added or removed makes the
  node stale. The graph's id reaches the salt through `kinds.GRAPH_ID`, set while the fingerprints are drawn. `speaker` and `mouth` are
  `added_later` (JF3), so the passes made before keep their takes.
- **The chain over frames.**
  - Lip-sync over a node's frames takes Face's path (`FramesPlace`): the read, a talking head per window or, with the model, the heads
    rendered calm and then `run_mouth` on the node's folder.
  - The paste goes into the node's `out/`, and on a failure only `work/` is dropped.
  - The plan's cost counts the read, a talking head per line and the head batches (or the batches and the mouth).
- ***Make it a graph*** now converts a Lip-sync step too. The node keeps the step's person, picture, mouth and speaker (by name). From then
  on it reads the shot's lines at Clay's places; the composition's laid places are not carried over.
- **Tests.** `test_post_lipsync_node_po5c2.py` covers:
  - the places, and the speaker by name and by default;
  - the fingerprint, and the plan's jobs;
  - the chain over a node's frames on the fake engine, for both mouths;
  - the shot found from its Post graph with no stand-ins (24 fps, a new scene's rate).
  
  The e2e scenario goes on from §7.14's step: *Make it a graph* turns it into a node with `speaker: Mara …`, and the node's Inspector shows
  Lip-sync and *the lines of*.
- **Screenshot:** `08-shots/po5c-03-lipsync-node.jpg`. Not measured yet: the card (PO5c-3).

### 7.16 PO5c-3 — the rig (2026-12-08)

**Where.** `engine/spikes/po5c_rig.py` runs on a copy of E76's *Followed* (the pictures hard-linked; `F:/loom2-projects/propo02-followed`
is no longer on the machine). It uses shot 2 (`fin_3dfcdecf`, 161 f at 16, the Post 1216×704), a private orchestrator, and the engine on
8188, one GPU job at a time. Nora is picked where Face picked her (650, 224 at frame 0), with her hero picture as the face.

**The line.** "Wait. I know this street." is written for Nora on the shot's own node. Kokoro voices it in 27.9 s on the CPU, through the
queue (1.95 s of speech), and it is laid on the lanes at 3.0 s. The stack from Nora down is rendered once: 161 frames with K4f's
signature (`[75, 51, 27, 3]`).

| run | read (SDPose) | talking head (S2V, 1 window) | head batches (Wan Animate) | total | VRAM peak | outside the head |
| --- | --- | --- | --- | --- | --- | --- |
| **column step** (the line as laid, frames 48–79) | 274 s · 3.0 GB | 205 s · 8.8 GB | 353 + 235 + 77 s · ≤ 8.6 GB | 1145 s | 8.8 GB | 0 levels |
| **node** (Clay's place, frames 0–31) | 236 s · 3.8 GB | 184 s · 8.2 GB | 357 + 236 + 77 s · ≤ 8.7 GB | 1090 s | 8.7 GB | 0 levels |

No fault. All 161 frames changed, always inside one head-sized square (60–135 px).

**What the eye sees** (`08-shots/po5c-04-rig-sheet.jpg`, `po5c-06-strip-column.jpg`, the close-up videos with the line's sound under
`engine/spikes/out/po5c/`):
- Inside the line's window the mouth speaks: it opens and shapes the words, in the column step and in the node alike.
- The expression is exaggerated (brows up, eyes wide), as E29b warned for S2V on a small head.
- The head box's lower edge shows across the scarf, as with Face (§7.12).

**Not met: "the head is Nora's outside the window."** Outside the line, Nora's lips stay parted and her brows raised over the whole shot,
including after the line. The November Face step on the same shot keeps her calm with her mouth closed (`po5c-05-face-vs-lipsync.jpg`).
My mouth-motion number (frame-to-frame change in the lower half of the head) does not separate in from out (31.4 against 32.5), because
the walk dominates it; the pictures are the measure here.

**The cause** (`graphs.py`, the head step):
- A Lip-sync pass gives *every* head batch `LIPSYNC_PROMPT` ("speaking the line with natural mouth movements") instead of Face's "a calm
  natural face".
- It also gives every batch a face video, which is a still of the reference head where no line plays.
- Here batches 1 and 2 (frames ≈ 81–160) hold no line at all.

The layer-level Lip-sync (AE4c) has always done the same; PO5c inherits it. **Proposed (the author's call):** a head batch that no line
window touches runs as Face does (no face video, the calm prompt). A batch that holds a window keeps both. Measured again on this rig
(≈ 19 min of GPU): the batches after the line should come out as Face's, and the frames before it in the same batch remain to be seen.

### 7.17 D220 tried and not taken → D221: a frame-by-frame bench (2026-12-08)

**Asked after PO5c-3:** the author chose *fix per frame too*. I tried a tuned Lip-sync chain (D220) on the same rig, five runs of about
19 min each, one GPU job at a time:
- the batches the line does not reach rendered calm (first with no face video, then held to a still of the reference head, with Face's words);
- the face video eased from the talking head to the reference over 6 frames at the line's edges;
- the Lip-sync words reworded, then put back.

| run (`engine/spikes/out/…`) | words | face video at the line's edges | calm batches | hand over the face |
| --- | --- | --- | --- | --- |
| `po5c` column · node (before) | E29b's | hard cut | — (every batch speaks) | no · no |
| `po5c2` column · node | reworded | eased | no face video | **yes** (whole shot) · no |
| `po5c3` column | reworded | eased | no face video | **yes** (whole shot, the same seed again) |
| `po5c4` column | E29b's | eased | no face video | only in the last batch (frames 150–160) |
| `po5c5` column | E29b's | eased | held to a still | **yes** (whole shot) |

**What worked, and what didn't:**
- The batches after the line came out calm like Face's where no hand appeared (`po5c4` frames 80–148, `po5c2`'s node).
- The mouth spoke inside the line in every run.
- Wan Animate is not deterministic here: `po5c4` and `po5c5` had batch 0 with the same inputs and seed, and one drew a hand while the
  other didn't.
- So one run per setup proves nothing. With the ease, a hand appeared in 3 of 4 column runs; with the hard cut, in none of 2.

Sheets: `08-shots/po5c-07-d220-runs.jpg` (Face · before · two runs after), `po5c-08-d220-last-batch.jpg`, `po5c-09-d220-node.jpg`.

**The author's direction (D221):** *We should not create solutions to specific problems, but only the tools to help fixing them … rather a
bench where we can work with animations using a frame-by-frame method — including lip-sync correction frame-by-frame.*
- D220 is not taken. The code is reverted, and the Lip-sync chain is PO5c-2's.
- Kept: the rig script's run name, `PO5C_ONLY` and `PO5C_SEED`.
- Next is a study of the frame-by-frame bench: what loom2 already has frame by frame, the bench proposed, and the author's questions.

### 7.18 PO6 — the plan (2026-12-10): colour at the shot (F10)

The frame-by-frame bench (proto03_frames) is built. PO6 is the last wave of §7.4. It needs no model: EffectCraft 0.12 has the tools,
checked against the real engine:
- *Lumetri Color* with the basic correction, curves, colour wheels (shadows, midtones, highlights), an **input LUT** and a **look**
  (*None*, *Custom* — a `.cube` file of one's own —, six built in: EC Warm Film, EC Cool Night, EC Bleach Bypass, EC Teal & Orange,
  EC Faded Matte, EC Monochrome) and its intensity;
- *Apply Color LUT*;
- *Levels (Individual Controls)*: black, white and gamma in and out, per channel.

Today these sit per layer (AE3). An adjustment layer can be added by hand (PO2b), but nothing makes it *the shot's grade*, and nothing
matches one shot to another (Episode's CE4 does, on FilmCraft, for the cut).

- **PO6a — the shot's grade.**
  - *Grade the shot ▶* (Post's step column, a *Colour* tile, and its toolbar) adds an adjustment layer named **Colour** at the top of
    the stack, with Lumetri Color on it, and picks it. Where one exists, it is picked instead.
  - Its dials gain the look, the look's intensity and the LUT file, beside the basic correction already shown.
  - Like every layer by hand, it is not the draft's (a new draft leaves it), and it is hidden, shown or removed like any layer.
- **PO6b — match to another shot.**
  - On the Colour layer: *Match to ▾* lists the shots that have a Post (else a clip in use). Picking one compares the middle frame of
    this shot, as it is under the Colour layer, with that shot's middle frame.
  - It adds (or updates) a *Levels (Individual Controls)* on the Colour layer that maps this shot's blacks, middles and whites onto
    the other's, channel by channel: per R, G, B, the 2nd and 98th percentiles become input black and white, the other shot's become
    output black and white, and the gamma carries the median.
  - It is computed and written out as plain values, readable and changeable afterwards, with no hidden state. Run again, the same
    effect is updated.
- **Checked by:**
  - offline tests: the match's values on synthetic frames, and the routes on the fake EffectCraft;
  - Vitest and e2e: *Grade the shot*, *Match to*;
  - the real EffectCraft: a matched frame's percentiles against the target;
  - screenshots. No GPU job.

### 7.19 PO6 built (2026-12-10 13:50)

As planned in §7.18, with two things the plan did not name:
- **Where it sits.** *Grade the shot* is a command (`anim.final.grade`): the Post strip's toolbar, *Add layer ▾* and the Colour section,
  which is new in Post's column (its rail tab between Shot and Voice). The section says whether the shot has a grade (*the Colour
  layer*, *· hidden*, or *none yet*). Its button is *Grade the shot ▶*, or *Open ▶* when the layer is there.
  *Match to ▾* is in the section and at the head of the Colour layer's Effects.
- **What Match to lists.** The server says, not the page: `GET /finals/{fid}/composition/match` gives every other shot with a Post,
  else a clip in use (the clip of the version in use, not of any version). The match reads the same choice, so the list is what the
  match uses (T8).

Also:
- Lumetri's dials gain the look, its intensity, the look file, the input LUT and its file.
- *Levels (Individual Controls)* is a curated Colour tile: its fifteen R, G, B dials are what *Match to* writes.
- A channel flat on either side (under 2 % of its range) has no blacks, middles and whites to carry: it is left as it is (0 to 1,
  gamma 1). Found on the fake engine's flat frames, where the first build wrote gamma 10.

Checked:
- offline tests: `test_post_colour_po6.py` (the percentiles carried within 2.5 levels; the list; the route adds one Levels and
  updates it; the refusals);
- Vitest `colour.test.ts`;
- e2e 128 of 129 in the full run alone (the one failure, *Shots in the new shell*, passed alone and does not touch Post); the
  scenario PO6 (*Grade the shot*, the look set to EC Teal & Orange, picked again with nothing made, *Match to* from the
  section and from Effects, one Levels after two matches);
- the real EffectCraft (`engine/spikes/po6_match.py`, CPU): a daylight frame matched to a dusk-graded one, the rendered frame's 2nd,
  50th and 98th percentiles equal to the target's in all nine readings.

![The match on the real engine: the source, matched, the target](08-shots/po6_match_sheet.jpg)

![Post with the Colour layer picked: the Colour section, Match to at the head of its Effects](08-shots/po6_colour.png)

![Lumetri's look, intensity and LUT dials; the Levels Match to wrote (identity on the fake engine's flat frames)](08-shots/po6_dials.png)

No GPU job. With PO4b built the next day (§7.20), every wave of §7.4 is done.

### 7.20 PO4b built — Widen, room beyond the frame (D224, 2026-12-11)

- **The author's answers (D224).** The room is there to reframe or pan: the Post's frame, size and format do not change. The sides are
  dragged out on the viewer, each on its own or even (one share on every side, the shape kept). Each axis reaches at most half the frame
  again.
- **What it is.** *Widen* in Passes › Everything below:
  - while it is the chosen pass, the viewer shows the frame at half size inside a dashed box of the grown canvas, the room shaded, with a
    handle on each edge;
  - *even* (on by default) moves every side with the one dragged; off, each side moves on its own;
  - the form line gives the grown size, the share across and up and down, the pieces and the time. The sides are whole even pixels, the
    same on the page as in the run (T8).
- **How it runs.**
  - It uses Repair's graph and model (Wan 2.2 Fun VACE, E68f's outpaint): the canvas is grown by the sides, the stack below pasted at its
    place, the room grey and masked, scaled to ≈ 0.4 MP, in pieces of 81 frames led in from the piece before.
  - The finisher brings VACE's canvas up to the grown size and pastes the picture below back exactly. Only a few pixels of its edge are
    feathered into the room, and a side not widened keeps its edge whole.
  - The step is a processing layer bigger than the frame (`ProcessingLayer.widen`). The composition puts its anchor in its middle and its
    position so the picture sits exactly on the frame (`_place_widened`): nothing looks different until the layer is moved or scaled.
    Checked on the real EffectCraft (`engine/spikes/po4b_place.py`, CPU): the frame equals the picture, 0.00 levels, for three sets of sides.
  - Widen is a step of the Post only: not a layer's take, not a pass over a graph node's frames (refused there), not on the Frames bench.
- **Rig (the FB4 project's copy of Followed shot 2: 161 frames at 1216×704, from the top step down; +25 % even: 152 px left and right, 88 px
  up and down, a 1520×880 canvas, VACE at 832×480 in 3 pieces; `engine/spikes/po4b_rig.py`).**
  - Cold 546 s (the engine started, the two experts loaded), VRAM peak 9.3 GB, no fault.
  - The composition's frame after the step against the frame before: 0.5 levels (the feathered edge band only).
  - The street goes on convincingly at 0, 4.5 and 9.5 s: shop fronts, balconies, sky and cobbles continue across the frame's edge.
  - The seam: the step from the picture's last column to the room's first is about the picture's own step a few pixels in (2.3–4.7 levels
    against 2.6–4.1), except the first frame's left edge (10.4 against 3.9).
  - The room is softer than the picture: VACE paints it at about half the Post's resolution and it is scaled up (Detail after Widen would
    work on the frame only).
- **Checked:** offline `test_post_widen_po4b.py` (the sides, the graph against the engine's nodes, the picture exactly in the middle, the
  route and the layer placed), the declarations, Vitest, the e2e scenario PO4b (the frame shrunk, the edges dragged even then one on its
  own up to the limit, run, the step a layer placed so the picture lines up).
- Screenshots: `08-shots/po4b-01-widen-sheet.jpg` (the step's frames, the frame's edge drawn), `po4b-02-widen-seam.jpg` (100 % across
  the right edge and the top-left corner), `po4b-03-widen-form.png` (the form and the handles).

![The Widen step's frames at 0, 4.5 and 9.5 s, the frame's edge drawn](08-shots/po4b-01-widen-sheet.jpg)

### 7.21 RS7 re-planned — *Copy to other shots…* (D225, 2026-12-11)

proto02 03's RS7 asked for a shot's processing as a record (`ShotVersion.process`) and its copy. Proto03 has since made each version's Draft
and Post graphs that record (K3, K4), and K8b's Library reuses node groups as copies. RS7 is therefore the copy alone, with the author's
three answers (D225): a **Draft** tick and a **Post** tick; the Post's AI steps arrive **owed**; a shot with its own work keeps a
**snapshot first** and the copied parts replace its own.

**Checked on the real EffectCraft first (CPU):** a project's layers and effects cannot cross through the clipboard (it empties when another
project opens), but `file.importProject` brings the source project into the target (its comp in a folder). `edit.copy` / `edit.paste`
then move layers between the two comps, and `effect.copy` / `effect.paste` move effects with their keys (on the comp made active by
`comp.open`). `project.delete` removes the imported comp (a folder goes with the layers that use it, so only the comp is deleted), and
`file.removeUnusedFootage` sweeps the rest.

| Sub-wave | What | GPU |
| --- | --- | --- |
| **RS7a** ✓ | **The copy's route and the Post's hand work.** `POST /story/shots/{sid}/copy` {to, draft, post}: a report per picked shot (copied, listed to redo, skipped with why). Post: the source's Post (its newest final with a composition); the target's, else one made from its take in use, else listed. The target's snapshot first. In the target's project, its own layers by hand and the effects on its draft layers go; the source's layers by hand are pasted at the top in their order, and each draft layer's effects are pasted onto the target's matching layer (the footage, the plate, the shadows; a character's layer by who it is, unmatched listed). The output settings are copied. `Composition.copied_from` remembers the source. | no |
| **RS7b** ✓ | **The Post's AI steps, owed.** The source's steps (from its Post graph; a Post made before the graphs: *Make it a graph…* first) become nodes of the target's Post graph with their settings and no takes, chained in the same order; nothing runs. A step whose pick lies in the picture (Repair's area, Face's person, Lip-sync's speaker) is listed to redo; Widen keeps its sides. The Post shows them owed, run by the author one at a time. | no |
| **RS7c** ✓ | **The Draft graph.** The source's Draft graph copied into the target version, bound to the target: its scene's passes, its stage and camera, each character's nodes onto the same character's figure (unmatched listed first), the source shot's own pictures (its stills, its depth) listed to remake. No takes. The target's earlier Draft graph is kept (the version remembers it, as a snapshot), and the copy remembers its source (Q6). | no |
| **RS7d** ✓ | **The place.** *Copy to other shots…* on a shot's right-click in the shot rail (Clay and Post) and in Shots: a sheet listing the Flow's shots to tick, the two ticks Draft and Post, *Copy ▶*, then the report (copied · to redo · skipped). | no |

**Checked by:** offline tests per sub-wave on the fake EffectCraft and the fake engine; the real EffectCraft for RS7a's copy (a grade, a
layer by hand with keys, a draft layer's effects, between two shots); Vitest and e2e for the sheet; screenshots. No GPU job: nothing copied
runs.

**RS7a built (2026-12-11 10:36).** `POST /story/shots/{sid}/copy` {to, post} (`draft` refused until RS7c) and `CompositionStore.copy_post`:
- the source is the shot's Post (its newest final with a composition, the version in use's first); a target without one gets it from its
  take in use (as *Compose the take*), else it is skipped and said;
- in the target: a snapshot first (*before a copy from ‹shot›*); its own layers by hand go; the effects on each matched draft layer go;
  the source's project imported, its layers by hand pasted on top in their order (keys, masks, effects with them), each draft layer's
  effects pasted onto the matching one (footage, plate, shadows by kind; a character or prop by its profile); the imported comp deleted,
  the unused footage swept;
- a picture or clip added by hand is copied under the target's `added/`; a pasted layer showing the source's own frames (a duplicate of its
  draft) is removed and listed; a source layer with effects whose character is not in the target is listed;
- the output settings copied; `Composition.copied_from` remembers the source.
Checked: offline `test_shot_copy_rs7a` (the grade with its look on top, the blur replacing the target's own effect, the target's layer by
hand gone, the duplicate listed, the output rate, the snapshot, a Post made from a take, the skips and refusals), and the same scenario on
the real EffectCraft (`engine/spikes/rs7a_real.py`, CPU): every check held. No UI yet (RS7d).

**What RS7b found (to settle before its build).** A Post graph cannot be composed while a node of its chain was never made
(`nodegraph.chain` refuses), so owed steps can sit in the target's Post graph only as nodes the composition does not show yet (its
*behind* list) until they are run. A target made before the graphs needs *Make it a graph…* first. Widen and the Frames bench's steps
have no node kind (Make it a graph leaves them as they are), so they would be listed, not copied.

**RS7b built (2026-12-11 11:02).** The copy route also brings the source's AI steps, owed:
- the source's steps are read from its Post graph's chain (the output down), or, for a Post made before the graphs, from its steps'
  records (each step's shown attempt, in the order they were made, its settings from the job that made it);
- each step's picks in the source's picture are dropped and listed: Repair's area ("draw its area again"), Face's and Lip-sync's person
  ("pick the person again"), Lip-sync's speaker ("pick the speaker again");
- a step of a kind no node has (Widen, the Frames bench) is listed, not copied;
- the target is made a graph first when it is not one (*Make it a graph…*, its snapshot kept), its Post graph is kept as a graph of its
  own (*… before a copy from ‹shot›*), and its chain becomes its draft with the copied steps over it, no takes: nothing runs;
- `graph_behind` now lists the chain's never-made steps too (the Post had listed only the steps it shows when its graph could not be
  read), so the Post says the copied steps are not made yet.
Checked: offline `test_shot_copy_rs7b` (the picks dropped and listed, a graph's chain read down from its output, the steps owed in the
target's Post graph in order, Widen listed, the graph kept, the Post behind), and both RS7a's and RS7b's route scenarios on the real
EffectCraft (`engine/spikes/rs7a_real.py`): held.

**RS7c built (2026-12-11 12:35).** The copy route's **Draft** tick (`draft: true`, with or without `post`): the source's Draft graph
(its version in use's) is copied into each picked shot's version in use and bound to it (`draft_copy.copy_nodes`, `draft_bind`):
- a scene pass reads the target's final (its version's, a figure performed first) on the matching layer — the plate and the shadows by
  kind, a character by its profile; a target with no final has its scene passes left out and listed ("render its scene");
- a character's nodes go onto the same character's figure: their ids and labels the target figure's, its reference and pose sequence the
  target's, Animate figure performed in the target's window from where its figure starts (its words, preset, strength and seed copied);
  a character the target lacks is listed first and left out with its nodes — what read its Over reads what was under it, and a union of
  the actors with one side left is that side;
- a picture of the source's scene and camera (a pass) becomes the target's pass of the same name for its camera; the source's own still
  (its frame, a picture of its scene that is no pass) is left out and listed to make again; a picture from the Bin (a sheet) is kept;
- Redraw draws the target's scene and camera when it named its scene, and keeps only the characters the target has (the others listed);
- a pass over frames keeps its settings, its picks in the picture dropped (as RS7b's); a Frames bench node (the source's frames) is left
  out, what read it reading its frames; a group's own nodes are bound the same way;
- no takes: every node to make; a node left with a required input unwired says so in the report;
- the target's own draft is kept as a graph of its own (*… before a copy from ‹shot›*) and replaced in place, so its Post graph reads the
  copy; a version with no draft gets one (*‹shot› · draft*); a final version keeps the draft it was made with, and a draft graph another
  version also names is not replaced — both said;
- `Graph.copied_from` remembers the source {shot, version, graph, revision, the graph it replaced}, kept through the author's edits.
A shot that took nothing is skipped with why; with both ticks, a Post that cannot come is listed under *the Post*.
Checked: offline `test_shot_copy_rs7c` (Gate's layered draft with Nora and a man into Quay, which has Nora only: Nora's nodes onto Quay's
figure with its reference, pose, window and start; the man's left out and the Overs and the actors' union rejoined; the clay pass
Quay's, the sheet kept, the still listed; Redraw on Quay's scene with Nora only; Repair owed; no takes; Quay's draft kept and replaced in
place, its Post graph reading it; the lineage kept through an edit; Pier given a draft, its scene passes listed; a final version left;
the refusals). No GPU job. No UI yet (RS7d).

**RS7d built (2026-12-11 13:20).** *Copy to other shots…* (`shots.copy`) is on a shot's right-click on the shot rail (Clay and Post
share it) and on Shots' storyboard cards, and as *Copy to…* in Shots' header. It acts on the shot right-clicked, else the shot open.
Its sheet (`CopyShotsSheet`):
- lists the Flow's shots in route order, then those on no route, with the source greyed;
- has the two ticks, Draft (offered only when the source's version in use has a Draft graph) and Post, with All and None;
- shows the count, and *Copy ▶* is enabled once a shot and a tick are picked;
- after the copy, shows the report per shot: what came, the list to redo, or *skipped* with why. A refusal (no Post to copy) stays in
  the sheet.
Its explanation is behind the title's ?. The shots are reloaded after a copy.
Checked: Vitest `copyShots.test` (3: the shot right-clicked or open, the Draft tick, the body posted, the report, a refusal, nothing
sent with nothing ticked); e2e *Copy to other shots (RS7d)* (the rail's right-click, the sheet, the Draft copied into the shot ticked,
the report, the graph remembering its source; screenshots `rs7d-copy-sheet`, `rs7d-copy-report`). RS7 is done.
