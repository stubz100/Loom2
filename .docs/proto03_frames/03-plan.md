<!-- markdownlint-disable MD013 -->
# 03 · The plan — waves FB0–FB6 and spike E82

Each wave ends usable, with its checks, e2e, screenshots and journal entry. A wave that runs a model also gets a rig, one GPU job at a time.
Nothing here starts before the author answers [04](04-questions.md). The answers may move the order, and a changed direction becomes a
D-number first.

## 1. The waves

| Wave | What it adds | Built on | Size |
| --- | --- | --- | --- |
| **FB0 · the bench** ✓ 2026-12-08 15:57 | *Frames* on the top rail (D222), opened from a Post layer or the stack at a point; the big frame, the strip (every frame), a range picked and looped with its sound, onion skin, compare; the edit list (empty) and the step it writes back to Post (a pass-through, nothing changed yet) | the shell's top rail (D157), Post's viewer and steps (PO2), `render_below`, `/clips/…/frames` thumbnails | ≈ 3–4 days |
| **FB1 · paint and clone** ✓ 2026-12-09 07:32 | Brush, Clone Stamp, Eraser on a frame or a range; clone from another frame (time shift) or from the stack below | EffectCraft Paint (`paint.stroke`, `paint.options`) in the pinned 0.12.0 (f36b2b3e has it) — the first loom2 use of it | ≈ 3 days |
| **FB2 · frames** | Hold, replace a range, drop and fill (blend; Timewarp); slip | EffectCraft Time Remapping / Timewarp, or files | ≈ 2 days |
| **FB3 · Edit and back** | Open a frame in Edit (neighbours as reference layers, the region as the selection); *Put back* at its frame; one frame after another over a range | Edit documents (`/documents`), its AI tab | ≈ 2–3 days |
| **FB4 · make again here** | A region (keyed box, or roto carried by `roto.propagate`) over a range, through Repair, Head, Mouth or the per-frame inpaint; the result feathered into the region only | the face chain and Repair over a range (`LayerPass` gains a frame range and a region), Roto Brush | ≈ 4–5 days + rig |
| **E82 · spike** | What the lip-sync lane needs, measured (§2) | — | ≈ 1–2 days, GPU |
| **FB5 · lip-sync frame by frame** | The words on the frames, the mouth lane, the character's mouth chart (World), the three ways from the lane to the picture, slip | FB1–FB4, E82's answers | ≈ 5 days + rig |
| **FB6 · the other sources** | The bench opened from a Post-graph node, a Clay take and a Bin clip, each writing back where 02 §5 says | FB0's source table | ≈ 2–3 days |

The order puts the tools that need no model first (FB1–FB3). They fix by hand what the PO5c runs got wrong, and they cost no GPU.

## 2. Spike E82 — what the lip-sync lane needs

Run on a copy of E76's *Followed*, shot 2, Nora's line from PO5c-3, one GPU job at a time.

1. **Words on the frames.** Find out whether an installed or open model places the line's words on the sound well enough to start from
   (forced alignment). The licences are read against EU terms and the variants (D17 / D26); the weights are fetched only with the
   author's approval, losers deleted (rule 1).
2. **The mouth chart.** Make Nora's mouth shapes with Edit's AI inpaint on her hero picture, one per shape, and judge each by eye.
3. **The three ways from the lane to the picture**, on the line's frames, with a sheet and a close-up video with the sound for the author:
   (a) the 2D paste; (b) Wan Animate following a face video made of the chart's shapes; (c) LatentSync. Times, VRAM, and what each looks
   like.

## 3. What each wave is checked by

- **Offline tests**, every wave:
  - the edit list (schema, replay, stale);
  - the step it writes;
  - the protocol calls (with the fake EffectCraft, as AE1–AE4 are tested);
  - a range pass's recipe and its region.
- **Vitest**: the strip, the range, the lane's frames (pure helpers).
- **e2e**: a bench scenario per wave, on the fake engine and fake EffectCraft.
- **Rig** (FB4, FB5): Followed shot 2, the PO5c-3 runs as the test case:
  - the hand at 150–160 cloned away;
  - the mouth closed at 0–47;
  - *street* moved a frame.
  
  0 levels outside the region; a sheet and a close-up with the sound.

## 4. FB0 as built (2026-12-08)

- ***Frames* on the top rail** (D222): a place of its own, keyed Ctrl+7, its tab after Post (World · Clay · Post · Frames · Story ·
  Episode · Bin; the first six keep Ctrl+1–6). Suite and scope `frames`.
- **The way in** is Post's layer menu, *Open in Frames ›*:
  - *everything from here down* (`anim.final.frames.below`);
  - *this layer only* (`anim.final.frames.layer`).
  
  Either one opens the session and switches to the bench.
- **A session** (`orchestrator/loom2/frames_bench.py`, `frames/<id>/`: `session.json` with fsio and `schema_version`, `in/` as opened,
  `out/` as the edit list makes it):
  - **the stack at a layer** is rendered by a queued CPU job, `frames_open`. It uses the same render Post's steps read
    (`pipeline.render_stack`, split out of `render_below`), one job at a time, and the session shows *opening* until it lands;
  - **a layer** is linked at once.
- **The bench** (`frontend/src/ui2/frames/`):
  - the sessions on the left;
  - the frame, big;
  - the onion skin: off, then 1–3 frames each side, the frames before reddish and after greenish;
  - the transport;
  - a strip of every frame: a click shows one, a drag picks a range;
  - Play loops the range with the shot's lines (`/frames/<id>/sound.wav`, the composition's audio mixed), or at the sequence's rate
    when no line plays;
  - Properties' new *Session* tab: where it came from, the edit list (empty until FB1), *Write back ▶*, *Drop the session…*.
  - Every verb is a command with a button; keys are Home, ←, Space, →, End, Esc, O and Ctrl+Enter.
- **Write back** (D222, FQ2): the stack becomes a step over the layer (*Processed · Frames*); a layer becomes a take of it, shown as its
  source. Written again, the same step or take takes the new frames (the step's footage is replaced in place). The route syncs the
  composition, and the bench reloads Post's when that final is open there.
- **The routes** (`routes/frames.py`):
  - `GET/POST /frames`, `GET/DELETE /frames/{sid}`;
  - `GET /frames/{sid}/frame/{n}` (PNG, or WebP with `size`) and `GET /frames/{sid}/sound.wav`, both on the media key;
  - `POST /frames/{sid}/write`.

## 5. FB1 as built (2026-12-08)

- **The tools** (Properties › *Session* › *Tool*): Look, Brush, Clone, Eraser (V, B, S, E).
  - A stroke drawn on the frame lasts the range picked on the strip when the frame shown is inside it, else the frame alone (*lasts* says which).
  - Settings: size, hardness, opacity; the brush's colour.
  - Clone *from*: frames earlier or later (−2: two frames back, each frame reading its own), or one frame held (every frame reading it).
  - Clone *place*: the same place, or a source picked on the frame (*Pick the source*; the next stroke takes the offset from its start, the
    strokes after keep it).
  - The eraser takes back the bench's own paint only (EffectCraft's *Paint Only*): the frame as opened shows again.
- **Each stroke is an entry of the edit list** (`FrameEdit`: kind, frames, points, settings), shown under the tool. An entry can be switched
  on or off, removed, or clicked to go to its first frame.
- **EffectCraft does the painting** (`frames_bench.py`): the session's own project `bench.ecproj` (the frames opened as one layer).
  - A stroke is `paint.stroke` with every option named (`stroke_params`: *Single Frame* or *Custom* N frames; Clone Time Shift, or
    Lock Source Time with the frame held; Clone Position for the place).
  - A switch or a removal makes the project again from the list (G1).
  - The frames an edit touches are rendered by the session into `out/` (an atomic replace; `in/` is never written). A frame no edit
    touches stays the frame opened, byte for byte.
  - Writing back renders the edited frames once more first.
- **Checked against the real EffectCraft 0.12.0** on a scratch sequence:
  - a clone held on frame 1 over frame 3's red square → the square equals frame 1 (0 levels), outside the stroke 0 levels;
  - the brush paints its colour;
  - the eraser brings frame 4 back exactly;
  - switched off, frame 3 is the frame opened again.
- **On real footage** (PO5c-3's `po5c4` Lip-sync step, the hand over Nora's face in 150–160): one Clone stroke held on frame 149 over her
  head, lasting 150–160 (`img/fb1-2-hand-cloned-away.jpg`).
  - The hand is gone in all eleven frames, and every other frame is untouched.
  - Her face holds still for those frames, and where the street moved behind her head since 149, the stroke shows the street of 149 —
    a smaller brush, or a few strokes, are the author's to choose.
- **Fixed on the way:** a session's `updated_at` is stamped to the microsecond (`utc_now_fine`). The frame URLs change with it, and two
  strokes in one second showed the earlier render; the e2e now checks it.
