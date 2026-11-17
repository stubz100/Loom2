# 04 — Spike E68: results

Each part as it is measured; the verdicts become decisions only after the author's look. Sheets in `engine/spikes/out/e68*/` (not in git).

## Summary (2026-11-17)

| Part | Proposed | Instead of / beside | Kept on disk |
| --- | --- | --- | --- |
| E68a H3 beyond FL2V | **beats** by `MiniMaxH3AddGuide` (land on their frame); **speaking** by an audio guide (English sync 0.59 in 138 s); Ref2VA promising (a face-on run owed); 10 s in one go drifts | LTX's anchors (F3); S2V (F6) | Ref2VA fp8 + its turbo (21.3 GB) |
| E68b Speaking | **InfiniteTalk** (sync 0.62 en / 0.47 de, any length, the still kept) | S2V (0.56 / 0.30); H3 the quick one for ≤ 5 s | Wan 2.1 I2V fp8, the patch, wav2vec2 (20.3 GB) — HuMo deleted |
| E68c Clay's passes | **Wan 2.2 Fun Control** (pose PCK 1.0 in 118 s; depth ρ 0.51) | Wan Animate (F8), LTX's plate (F13), the guided stage clip (F7) | the Fun Control pair (26.6 GB) — H3's ControlNet deleted |
| E68d motion drawn | **Wan Move** (5–25 px off a drawn path vs 35–80 with words) | Fun-Camera's list of moves (F4); new U2 | Wan Move fp8 (15.3 GB) |
| E68e LTX-2.5 | **1080p from the model** (U12: 1920×1088 two-stage in 557 s, 9.6 GB, FaceSim 0.77); **not** at Draft — identity equal to 2.3, twice as slow | LTX-2.3 stays for F1–F3, F5, F7, F12, F13 | the 2.5 transformer bf16, Gemma-4 12B, both VAEs, the ×2 upscaler (66 GB) |
| E68f repair | **VACE** repairs a masked part (3.6 levels outside) and widens a take | new U5 / U6 | the Fun VACE pair + T2V Lightning (34.6 GB) — Fun Inpaint deleted |
| E68g Kandinsky 5 | — **not run**: its VAE is HunyuanVideo's (licence excludes the EU, D17) | — | — |

Losers deleted: HuMo 17B / 1.7B + Whisper (22 GB), H3's ControlNet (7.8 GB), Fun Inpaint (26.6 GB). None of the proposals is built yet —
each becomes a decision (a D-number) when the author takes it, then a wave with its rig acceptance.

## E68a — MiniMax H3 beyond first + last frame (run 2026-11-14 17:29–17:46)

`engine/spikes/e68a_h3.py`; pinned engine v0.39.0, H3's own nodes; 864×480 at 24 fps, one seed, six jobs one after another. Weights: E64's
(FL2VA pruned fp8 scaled, 8-step turbo) plus H3's Ref2VA transformer (pruned fp8 scaled, 19.5 GB) and its 4-step turbo (1.8 GB), fetched
for this part.

| Part | What ran | Time · VRAM peak | Measured | Reading |
| --- | --- | --- | --- | --- |
| ref (U1) | Ref2VA from two pictures of the bench's red-haired woman (portrait-grief, alley-rain), no start still; "walks along a harbour quay at dusk", 124 f, 4 turbo steps | 140 s · 8.4 GB | FaceSim to her face 0.23 mean (min 0.06, 16 / 16 frames with a face); RS6i's Wan clip from a still of her 0.38 | She is recognisably the character (hood, red braids, cloak) in a new place built from the two pictures — but she walks away along the quay: most frames show her in profile or from behind, where FaceSim is blind (D164). Identity from references is **promising, not proven**; a framing that keeps her face toward the camera is the next test |
| beat (F3) | FL2VA from bench 03's crouch, the standing frame anchored at frame 62 (`MiniMaxH3AddGuide`), against the same seed without | 120 s / 152 s · 8.2 GB | closest to the anchor at frame **63** (distance 2.7; at 62: 2.8); without the anchor at 62: 20.7, closest at frame 9 | **Works**: the beat lands on its frame and holds; LTX's anchors were the only beats loom2 had (F3) |
| voice (F6) | FL2VA on the portrait with E20's line as an audio guide at frame 0, 124 f (5.2 s) | 138 s (en) / 120 s (de) · 9.5 GB | sync r **0.59** English (bar 0.5; S2V 0.49–0.72, D88 0.635 in 282 s), **0.46** German (S2V 0.32–0.37); FaceSim 0.73 / 0.69 | **Works in English** at half S2V's time with the face held and an expressive delivery; German better than S2V's but under the bar |
| long (U8) | FL2VA from bench 02's start frame, 243 f (10.1 s) | 352 s · 9.5 GB | FaceSim to the start 0.83 → −0.01 (middle) → −0.01 (end) | **Drifts**: after ~5 s her face turns doll-like and the market's sign melts into letters that mean nothing — 10 s in one generation is not a shot; 5 s clips with beats (or a start-face anchor at a later frame, untested) are |

**E68a verdicts proposed:** H3 beats (F3) and H3 speaking (F6, English) are adoption candidates; Ref2VA (U1) wants a second run framed on
the face before a verdict; 10 s in one go (U8) is not taken. The Ref2VA weights stay until that second run.

## E68b — Speaking (run 2026-11-17 08:22–09:13)

`engine/spikes/e68b_speaking.py`; the portrait (bench portrait-grief) and E20's lines — en1 (4.6 s, English), de1 (5.4 s, German), and a long
line (en1 + en2, 9.9 s); E18's scores (sync r bar 0.5, FaceSim to the portrait). Weights fetched for this part: Wan 2.1 I2V 14B fp8 (15.3 GB),
the InfiniteTalk single-speaker patch (4.8 GB), the Chinese wav2vec2 base (0.2 GB), HuMo 17B fp8 and 1.7B, Whisper large v3 (22 GB). H3's
rows are E68a's (5.2 s at 24 fps).

| Method | Line | Clip | Time · VRAM peak | sync r | FaceSim | Reading |
| --- | --- | --- | --- | --- | --- | --- |
| **InfiniteTalk** (Wan 2.1 I2V + patch, 6 steps, 25 fps, 81-frame windows) | en1 | 6.1 s | 324 s (the session's first, cold) · 9.4 GB | **0.62** | 0.82 | keeps the still exactly; natural delivery |
| | de1 | 6.1 s | 312 s · 7.2 GB | 0.47 | 0.80 | German nearly at the bar |
| | long | **11.9 s** (4 windows) | 775 s · 7.4 GB | **0.64** | 0.81 | the face holds across the windows — long dialogue works |
| **H3** (E68a) | en1 | 5.2 s | **138 s** · 9.5 GB | 0.59 | 0.73 | the fastest; one window (≤ ~5 s before drift, E68a) |
| | de1 | 5.2 s | 120 s · 8.4 GB | 0.46 | 0.69 | |
| HuMo 17B fp8 (6 steps + lightx2v) | en1 | 3.9 s | 213 s · 8.1 GB | 0.32 | 0.67 | **re-draws the person** from the reference — hood down, hair loose, new framing |
| | de1 | 3.9 s | 207 s · 5.9 GB | 0.25 | 0.64 | |
| HuMo 1.7B (30 steps, CFG 5) | en1 | 3.9 s | 374 s · 8.0 GB | 0.40 | 0.77 | re-draws; adds a hand |
| **S2V** at Fast (today's Speaking) | en1 | 4.8 s | 415 s · 7.7 GB | 0.56 | 0.80 | the same-day baseline; brightens frame 0 |
| | de1 | 4.8 s | 406 s · 7.6 GB | 0.30 | 0.75 | |

**E68b verdicts proposed:** **InfiniteTalk** is the Speaking candidate — over S2V in sync (English 0.62 vs 0.56, German 0.47 vs 0.30), about
S2V's time per second of clip (≈ 53 vs 86 s), any length by its windows (11.9 s held), the still kept exactly. **H3** stays the quick
alternative for a line of ≤ 5 s (half InfiniteTalk's time, E68a). **HuMo** is out — it does not keep the shot's picture (a subject-reference
model, against G4) and its sync is under the bar: its weights deleted (22 GB). S2V would be replaced when InfiniteTalk is built.

## E68c — Clay's passes driving other models (run 2026-11-17 09:57–10:10)

`engine/spikes/e68c_control.py`; the passes of Followed's market walk (final `fin_3dfcdecf`), the first 5 s. Weights fetched: Wan 2.2 Fun Control
A14B fp8 pair (26.6 GB), H3's Fun ControlNet Union 2.0 bf16 (7.8 GB). The baselines are the product's own takes of that final (2026-11-04).

| Case | Method | Time · VRAM peak | Score | Reading |
| --- | --- | --- | --- | --- |
| **C1** a character's performance in its window (480×848: the placed reference + the window's pose) | Wan Animate (the product's take) | E19: 264–297 s a window | PCK **1.0** · FaceSim 0.14 | the bar |
| | **Wan 2.2 Fun Control** (reference as its image, the pose as control; Lightning 2 + 2) | **118 s** · 8.8 GB | PCK **1.0** · FaceSim 0.21 | the same figure on the same plain backdrop, the pose exactly — **equal to Animate at under half its time** |
| | H3 Ref2VA + ControlNet (reference as `<Picture 1>`) | 172 s · 8.5 GB | PCK 0.995 · FaceSim 0.07 | follows the pose but re-draws her (hair loose, another face) and invents a street behind her (the prompt named a market — partly the test's doing); a layer that brings its own background is wrong for Layered |
| **C2** the plate along the path (the scene's camera: the plate's still + the bare set's depth) | LTX-2.3 (the product's plate) | E5b: ≈ 141 s / 121 f | depth ρ 0.48 | the bar (the metric's ceiling from the still: 0.19 — the still and the pass line up loosely; the clips' scores are comparable among themselves) |
| | **Wan 2.2 Fun Control** on the depth | 188 s · 8.8 GB | depth ρ **0.51** | holds the street steadiest, the couple walk in it — **at least LTX's** |
| | H3 Ref2VA + ControlNet on the depth | 181 s · 8.4 GB | depth ρ 0.28 | pushes in until the couple fill the frame — the depth not followed |

FaceSim is blind on these small faces (D164); the sheet is the look (`engine/spikes/out/e68c/sheet.jpg`).

**E68c verdicts proposed:** **Wan 2.2 Fun Control** is the control candidate — as an alternate engine for a character's performance (F8,
beside Wan Animate: the same adherence in under half the time), for the plate along the path (F13, beside LTX) and the stage clip's guided
method (F7, Wan's look on Clay's blocking). H3's ControlNet is out for now (it re-draws the figure and does not hold the depth): its weights
deleted (7.8 GB).

## E68d — motion drawn as a path (run 2026-11-17 10:29–10:45)

`engine/spikes/e68d_move.py`; Wan-Move 14B 480P (on Wan 2.1 I2V; Kijai's fp8 repack, Apache-2.0, 15.3 GB fetched) on ComfyUI's template (lightx2v,
6 steps, CFG 1, er_sde), 832×480, 81 f at 16 fps. Each path with it (strength 1) and without (strength 0: the same model, words and seed).
Score: a 32-px patch at the path's start tracked frame to frame (NCC) — its distance to where the path puts it (checked on a synthetic slide:
0.5 px when followed, 20 px when static).

| Path | With the path | Words only | Reading |
| --- | --- | --- | --- |
| hand — the compass raised toward her face (130 px) | **25 px** off on average (74 px at the end) · 166 s | 80 px (167 px at the end) · 151 s | the compass rises to her face as drawn; with words her arm swings the other way |
| walk — her body left across the alley (175 px) | **13 px** (36 px at the end) · 159 s | 55 px (56 px) · 151 s | the point travels along the line — partly by the camera tracking with her rather than by her steps; with words she turns her back |
| camera — three background points left 0.08 (67 px) | **5 px** (4.5 px at the end) · 155 s | 35 px (74 px) — the background moved 2 px | **a pan as drawn**; words alone never move Wan's camera (E4b) |

VRAM 7.0–9.0 GB peak.

**E68d verdict proposed:** **Wan Move** is the motion-path candidate (U2, and F4 beside Fun-Camera: any move drawn, not only a listed one),
at Fun-Camera's time (150–166 s vs 105–168 s). For the form: a drawn path may be honoured by moving the camera instead of the thing — the
author should be able to pin points that must stay (a still track) as well as draw the ones that move. The weights stay.

## E68e — LTX-2.5 (run 2026-11-17 14:29–14:59)

Access granted 2026-11-17; fetched from `Lightricks/LTX-2.5` itself (no mirror): the distilled transformer in bf16 (39.1 GB) cast to fp8 at
load (`weight_dtype fp8_e4m3fn`, streamed as LTX-2.3's is), the Gemma-4 12B encoder with its projection in bf16 (24.5 GB), the video and audio
VAEs, the ×2 latent spatial upscaler (one new engine path, `latent_upscale_models`). The Draft graph is loom2's own `build_i2v` for
`ltx23-distilled-fp8` with LTX-2.5's parts swapped in (euler_ancestral, the 2.5 template's 8 sigmas); 1024×576, 121 f at 24 fps, the same seed.
The 1080p graph is the template's two stages: 960×544, the latent ×2 by the upscaler, the start image placed again at 1920×1088, 3 refine
steps. The two models alternated, so every run loads its weights cold — as the product does after another model's job. Script
`engine/spikes/e68e_ltx25.py`; sheet `engine/spikes/out/e68e/sheet.jpg`.

| Case | Model | Time (sampling) · VRAM peak | FaceSim to the start | Reading |
| --- | --- | --- | --- | --- |
| bench 01 (her in the alley, Draft) | LTX-2.3 (the product) | 195 s (8 × 6.2 s) · 9.2 GB | **0.64** | she turns and looks down by the end — the face lost in the last second |
| | LTX-2.5 | 418 s (8 × 7.9 s) · 10.4 GB | 0.62 | she keeps facing the camera as it pushes in — but a red neon doorway and a purple sign appear that the still never had |
| bench 03 (the crouch → stand, Draft) | LTX-2.3 | 184 s (8 × 6.5 s) · 9.1 GB | 0.35 | rises slowly; last frame to the end image 3.0 |
| | LTX-2.5 | 387 s (8 × 8.3 s) · 10.3 GB | 0.34 | stands within a second, then holds; last frame to the end image **2.2** |
| bench 01 at **1920×1088** | LTX-2.5 two-stage | **557 s** (8 × 7.1 s + 3 × 135 s) · **9.6 GB** | **0.77** | sharp, her face held throughout; the same invented pink sign on the right |

**Reading.** At Draft LTX-2.5 gives nothing measurable over 2.3 — identity equal (0.62 vs 0.64, 0.34 vs 0.35), the end pose reached a little
closer — at twice the time: sampling is ~25 % slower a step, and the rest is loading the 24.5 GB Gemma-4 encoder and casting the 39 GB
transformer, every cold job. It also adds light sources to the scene unasked. **Not proposed** for F1–F3, F5, F7, F12 or F13: LTX-2.3 stays.
What 2.5 adds is **U12, 1080p made by the model**: 1920×1088 × 121 f in 9.3 minutes, under 10 GB on the 16 GB card, the face held (0.77) —
the only native 1080p clip measured on this rig (the clip upscaler took 18 min and was not offered, D153). **Proposed** for U12 as a hero
tier on the image-to-video form (*1080p* beside Draft / Fast), with LTX-2.3 kept as the default. A warm run (the same model twice) was not
measured; the cold numbers are what a storyboard session meets. The weights (66 GB) stay as the U12 candidate; they go if U12 is not adopted.

## E68f — repairing inside a take, widening it, and first + last frame (run 2026-11-17 11:59–12:11)

`engine/spikes/e68f_repair.py`; Wan 2.2 Fun VACE A14B fp8 pair (32.3 GB) with the Wan 2.2 T2V Lightning pair (2.3 GB), Wan 2.2 Fun Inpaint A14B
fp8 pair (26.6 GB) with the I2V Lightning pair; 2 + 2 steps, CFG 1, shift 8. The take is RS6i's bench-01 Wan Draft clip (832×480, 81 f @ 16).

| Case | Method | Time · VRAM peak | Score | Reading |
| --- | --- | --- | --- | --- |
| **repair** (U5) — the shop sign painted out of the take (a still mask, grey in the control video) | **VACE** | 199 s · 7.8 GB | outside the mask **3.6** levels from the take, inside 13.6 | the sign is gone, the wall continues; the rest of the take plays as before — **works** |
| **widen** (U6) — 832 → 1120 px, 144 px each side | **VACE** | 220 s · 8.3 GB | the take's own 832 px changed by **4.9** levels | brick wall and crates on the sides, the centre kept — **works** |
| **first + last frame** (F2) — bench 03 crouch → stand | Wan 2.2 I2V FLF (the product's graph) | 119 s · 9.4 GB | last frame to the end image 5.8; largest jump 5.5 (median 2.5) | rises gradually to the end pose; no morph on this 81-frame gap |
| | Wan 2.2 Fun Inpaint | 108 s · 8.8 GB | 1.0; largest jump 0.8 (median 0.4) | lands exactly on the end image — but rises almost at once and then stands still |

**E68f verdicts proposed:** **VACE** is the candidate for repairing a take (U5: a painted mask in Final, beside the layer passes) and for
widening one (U6: Episode / Final's output) — 200–220 s at Draft, the rest of the take kept. **Fun Inpaint** is out: on this task Wan's own
first + last frame moved better and did not morph; its weights deleted (26.6 GB). The VACE and T2V Lightning weights stay.

## E68g — Kandinsky 5 (not run: licence, 2026-11-17)

Kandinsky 5's own weights are MIT, but its repository ships only the transformer: the video it makes is decoded by the **HunyuanVideo VAE**
(ComfyUI's template: Kijai/HunyuanVideo_comfy, Tencent Hunyuan Community licence), whose terms exclude the EU — D17, as Hunyuan3D and
HunyuanVideo 1.5. Not fetched. It would come back only with a VAE under terms that hold in the EU.
