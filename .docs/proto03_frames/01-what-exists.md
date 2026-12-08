<!-- markdownlint-disable MD013 -->
# 01 · What loom2 has frame by frame today

Read 2026-12-08 at 42cffdb. For each place it lists what can be done to **one frame or a few frames** of a moving picture, and what cannot.
The PO5c-3 rig (proto02 08 §7.16–§7.17) is used as the test case: Nora speaks her line, and a hand is drawn over her face in some runs.

## 1. The places

| Place | What it holds | What one frame can get today | What it cannot do frame by frame |
| --- | --- | --- | --- |
| **Clay › Process** (the old Animate player, `suites/animate/AnimateSuite.tsx`) | a shot's takes (clips) | scrub, step, a filmstrip (`/clips/{id}/frames/{n}?size=`); **Extract frame / Extract range** (≤ 24 frames → Bin pictures, `frame-extract` lineage); **Send frame to Edit** | nothing comes back: an extracted frame edited in Edit stays a Bin picture and never returns into the take |
| **Clay › Process › Windows** (`WindowsView.tsx`, D163 / D165) | a layered final's character layers | a figure's **window** and **head box** as keyframed boxes over the frames, moved or keyed by hand | only boxes; the box drives the face chain, nothing else |
| **Clay's timeline** (Scene) | the scene: poses, keys, the camera, the Lines lane (RS4b, derived) | keys at a frame (performance, camera, props); the pose editor (D141) | works on the 3D scene, not on generated pixels; the Lines lane is read-only (each line where its voice puts it) |
| **Edit** (`suites/edit`) | one picture as a document (.ora) | everything a picture editor does: brushes, masks, selections (quick select, magnetic lasso), healing, free transform, text, adjustment layers, **AI inpaint / outpaint / refine with references** (D152), PSD export | one picture only: no sequence, no neighbouring frames, no onion skin, no way back into a clip |
| **Post › Composition** (EffectCraft under it, `compositionStore.ts`, `FinalEditor.tsx`) | a shot's layers: the draft (or its layers), steps over everything below, layers by hand | scrub and step; **compare** (wipe, side by side, difference against the frame without a layer); keyframed **properties** and **masks** (rectangle, ellipse, points; *Follow the motion*); Object Matte from a click; effects; snapshots | no paint, no clone, no per-frame retouch; a pass (Repair, Face, Lip-sync, Detail) always runs over **the whole shot**; Repair's area is one still box for every frame |
| **Post › Graph** (proto03 K3–K4) | the shot's Post graph: nodes, takes | a node's takes, one held (K3c); **keys on keyable settings** (K7d: a value per frame, eased between keys); the *Frame* node (one frame as a picture); *Redraw* (a picture through a model); *Picture to clip* with pictures keyed at frames | no node works on a range of frames or a region over a range; no per-frame paint |
| **Episode** (FilmCraft) | the cut | razor, trims, speed, ripple, slip — frame-accurate, per clip | inside a clip: nothing |
| **The face chain** (Face / Lip-sync, `engine/finishers.py`, `pipeline.py`, `heads.py`) | head boxes per frame, talking heads per line window, Animate head batches, LatentSync's mouth | everything is made per frame **inside** the chain, then pasted | the author cannot touch any of it: not one head, not one window, not one batch; a bad batch means the whole chain again (≈ 19 min on Followed shot 2) |

## 2. What EffectCraft has and loom2 does not use

Post's composition is an EffectCraft project (`comp.ecproj`) driven over its remote protocol. loom2 uses eight of its tool calls
(`get_comp`, `get_layer`, `get_property`, `set_property`, `command_batch`, `render_frame`, `list_effects`, `save_project`) and the
commands behind them (keys, masks, track mask, effects, layer timing). **EffectCraft has more** (`../effectcraft/docs/effects.md`,
`crates/engine/src/commands/paint.rs`, `roto_cmds.rs`):

| Tool | What it does | Why it matters frame by frame |
| --- | --- | --- |
| **Paint** (`ec.paint.paint`; `paint.stroke`, `paint.options`) | After Effects' Brush, **Clone Stamp** and Eraser, non-destructive: each stroke is a property group on the layer, animatable; a stroke can last **one frame** (*Single Frame*), a custom length, or the whole layer | a stroke on one frame; **clone from another frame** (*Clone Time Shift*): the face from frame 140, where there is no hand, painted over frame 150 |
| **Roto brush** (`roto.stroke`, `roto.propagate`, `roto.status`) | a matte painted on a frame and carried forward / back | the region a fix touches, over a range, without drawing it on every frame |
| **Time** (`ec.time.timewarp`, Pixel Motion Blur, Time Remapping) | retime, hold, interpolate frames | drop a bad frame and let its neighbours fill it; hold a frame |
| **Inpaint** (`crates/raster/src/inpaint.rs`) | classic content fill of a region | a small blemish, no model |

These have been read and noted before (proto01_animate 20, 21: *the roto brush stays unbuilt until asked*), never built.

## 3. The test case: what it would have taken to fix PO5c's runs by hand

| What went wrong | What the author can do today | What a frame tool would do |
| --- | --- | --- |
| a hand over Nora's face in frames 150–160 only (`po5c4`) | run the whole chain again (≈ 19 min) and hope Wan draws no hand | clone the face from frame 148 over 150–160 (Clone Stamp, *Clone Time Shift* −2…−12), or hold frame 149 |
| the mouth open at frames 0–47, before her line (PO5c-3) | nothing (the words and the face video are the chain's) | re-make the mouth on those frames only: a mouth closed from a calm frame, or LatentSync over 0–47 with silence |
| the mouth a few frames late on *street* | slip the line on its lane and run the chain again | slip the mouth's frames against the sound; pick the shape on the frame where it is wrong |
| the head box's lower edge across the scarf (§7.12) | nothing | paint the scarf back from the stack below (clone from the layer underneath, same frame) |

## 4. What follows from it

- **The pieces exist but sit apart.** Edit has the best picture tools, but only for one picture. EffectCraft has frame tools (paint,
  clone in time, roto, retime) that loom2 never wired. The face chain has per-frame material (heads, boxes, windows), but the author
  cannot see it or touch it.
- **Nothing goes back.** No path takes an edited frame back into a clip, a step or a node's output.
- **Every model pass is all or nothing.** A pass runs over the whole shot. There is no *this region, these frames, again*.
- **Lip-sync has no handle at all.** The line's timing is the only control (on the lanes, or Clay's place). The mouth shapes, their
  frames and the slip against the sound are all the chain's.
