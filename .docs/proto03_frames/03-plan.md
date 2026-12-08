<!-- markdownlint-disable MD013 -->
# 03 · The plan — waves FB0–FB6 and spike E82

Each wave ends usable, with its checks, e2e, screenshots and journal entry. A wave that runs a model also gets a rig, one GPU job at a time.
Nothing here starts before the author answers [04](04-questions.md). The answers may move the order, and a changed direction becomes a
D-number first.

## 1. The waves

| Wave | What it adds | Built on | Size |
| --- | --- | --- | --- |
| **FB0 · the bench** | *Frames* on the top rail (D222), opened from a Post layer or the stack at a point; the big frame, the strip (every frame), a range picked and looped with its sound, onion skin, compare; the edit list (empty) and the step it writes back to Post (a pass-through, nothing changed yet) | the shell's top rail (D157), Post's viewer and steps (PO2), `render_below`, `/clips/…/frames` thumbnails | ≈ 3–4 days |
| **FB1 · paint and clone** | Brush, Clone Stamp, Eraser on a frame or a range; clone from another frame (time shift) or from the stack below | EffectCraft Paint (`paint.stroke`, `paint.options`) in the pinned 0.12.0 (f36b2b3e has it) — the first loom2 use of it | ≈ 3 days |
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
