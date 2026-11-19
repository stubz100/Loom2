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
| E68h LTX-2.5's other improvements | **native multishot, each shot's still at its cut** (hard cuts on the frame, the face held across the cuts: the market shot 0.51 to the close-up vs 0.14 as separate clips; 261 s for 10 s vs 301 s); warm Draft 124–126 s (≈ 2.3's); the enhancer on the CPU only (16–24 min a prompt; the face 0.81 vs 0.75, no invented lights) | separate clips per shot (F1) | the conv VAE, the duration head, Gemma-4 E2B — DFR **works with the right settings** (third run 2026-11-18: 1280×704, IC-LoRA 0.5, the start picture at stage 1's size — 338 s, 9.5 GB, FaceSim 0.72, the most detail; FHD spills); the enhancer 4 s a prompt on the GPU's plain path (second run 20:00–21:27) |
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

## E68h — LTX-2.5's other improvements (run 2026-11-17 15:22, crash; CPU 16:12–17:55; GPU 17:56–18:33)

The model card's list, the author's ask; native multishot measured as a way to finish an episode (the author opted in). Fetched (`--only e68h`):
the conv VAE, the duration head, the temporal ×2 upscaler, Gemma-4 E2B-it bf16 (Comfy-Org, Apache-2.0); DFR's pixel IC-LoRA is in its own
gated repository (`e68h2`, the author's access owed — DFR not run). Scripts `engine/spikes/e68h_ltx25_more.py` (GPU) and
`e68h_enhance_cpu.py` (the enhancer); sheet `engine/spikes/out/e68h/sheet.jpg`.

**The prompt enhancer faulted the GPU.** Its first job (`TextGenerateLTX2Prompt` on E2B, 9.7 GB) generated 84 tokens at ≈ 50 tok/s, then ROCm
reported `hipErrorLaunchFailure`; the job hung 10 min, the spike sent the next job and the machine hard-reset (journal 15:39). Since then
every spike stops on the first fault and the product's queue halts on one (journal 16:09). **On the CPU** — a second engine with `--cpu`, the
GPU hidden from the process, checked in `/system_stats` before anything is sent — it is safe but slow: fp16 24 s a token, fp32 22 s, fp32 on
4 threads 21 s, bf16 or 16 torch threads slower still, **fp32 on one thread 2.3 s** (the ROCm wheel's threaded CPU path, as with Kokoro). At
temperature 0.01 E2B wrote its paragraph twice and ran to the 600-token limit: 1454 / 975 / 1081 s for bench 01, bench 05 and the multishot
screenplay (half that with a stop or a shorter limit). The text describes the still well (her braids, the hood, the neon, the compass),
adds a soundscape, keeps the camera as asked; on bench 05 it calls the hood a sweatshirt and adds a piano; in the screenplay "Cut to" became
"A moment later, a medium shot".

| Part | What ran | Time · VRAM peak | Measured | Reading |
| --- | --- | --- | --- | --- |
| duration | `LTXVDurationPredictor` on bench 01–05 and the screenplay | 51 s · 9.4 GB | 4.0 · 5.3 · 3.8 · 5.8 · 4.6 s; the three-shot screenplay 7.2 s | sensible lengths; under D197 a shot's length is its scene's — a suggestion at most |
| Draft, warm | LTX-2.5 bench 01, the model loaded by the duration job | 217 s (part load) · 10.4 GB; bench 05 **126 s** · 9.3 GB | FaceSim 0.63 / 0.75 | **warm LTX-2.5 ≈ 125 s** — LTX-2.3's warm Draft is 141 s (E5b): E68e's "twice as slow" is the cold load only |
| conv VAE | bench 01, the conv VAE for encode and decode | 138 s (its load included) · **8.7 GB** | FaceSim 0.65, edges 470 vs 380 | looks the same as the diffusion decoder; 1.7 GB less at the peak; its speed gain not shown |
| enhanced | bench 01 / 05 with E2B's text | 124 s / 124 s · 9.0 / 9.4 GB | FaceSim 0.64 (plain 0.63) / **0.81** (plain 0.75) | bench 01 keeps the alley — the plain prompt's run invented a red neon door; bench 05 holds the face better |
| multishot: separate | the three shots as three clips (today's way), 81 f each | 3 × 100 s = 301 s · 9.4 GB | each shot to its still 0.57 · 0.05 · 0.74; to the close-up's face 0.34 · **0.14** · 0.74; cuts at 81, 162 | the bar |
| multishot: prompt | one pass, the first still + the screenplay, 241 f | 565 s · 9.3 GB | soft cuts (2.7 / 1.7 × the median change) at 91, 181; 0.63 · 0.00 · 0.32 | **invents its own shots**: a lantern-lit flower market, the close-up in that market — the second and third stills never reached |
| **multishot: guided** | one pass, each shot's still placed at its cut (`LTXVAddGuide` at 80 and 160) + the screenplay | **261 s · 7.9 GB** | **hard cuts at 79, 162** (21.5 / 33.1 ×); to its still 0.54 · 0.01 · **0.77**; to the close-up **0.33 · 0.51 · 0.77** | each shot starts on its still and the face holds across the cuts — the market shot's face is the close-up's (0.51 vs 0.14); the close-up's light warms to match; faster than three clips |
| multishot: guided + enhanced | as guided, E2B's screenplay | 264 s · 9.4 GB | cuts at 80, 162; 0.47 · 0.06 · 0.81; to the close-up 0.25 · 0.20 · 0.81 | no gain over the plain screenplay |

FaceSim is weak on the market shot's small face (as noted for clips before) — read its 0.51 against 0.14 with the sheet beside it.

**Reading.** (1) **Native multishot works for finishing an episode when every shot's still is placed at its cut**: the cuts land on the
frame, each shot starts on its own picture, the character's face and the light carry across the cuts, and three shots take 261 s against 301 s
as separate clips. From the first still and words alone it is no use to a storyboard — it writes its own shots. Measured: three shots, 10 s,
Draft 1024×576; longer runs, more shots, a shot's end picture, and Clay's takes as the source are not. → **D200**. (2) **Warm LTX-2.5 is as
fast as LTX-2.3**; the cold load (≈ 4 min of the 24.5 GB encoder and the fp8 cast) is what E68e saw. (3) **The conv VAE** costs nothing
visible and peaks 1.7 GB lower — the one to use if 2.5 is built. (4) **The enhancer** helps (bench 05's face, bench 01's alley kept) but
only runs safely on the CPU here, 10–24 min a prompt — not proposed as a button; a decision of its own if wanted (a shorter limit and a stop
on repetition would halve it). (5) The duration head works but D197 fixes a shot's length. (6) DFR waits on the IC-LoRA's access.

### E68h, second run (2026-11-17 20:00–21:27): DFR, the enhancer on the GPU, multishot from the takes

The author got DFR's IC-LoRA (`--only e68h2`) and set multishot's place: Episode, a finishing pass over shots that already have their takes
(Q33 c). Sheet `engine/spikes/out/e68h/sheet.jpg` (the first run's kept as `sheet_main_1835.jpg`).

| Part | What ran | Time · VRAM peak | Measured | Reading |
| --- | --- | --- | --- | --- |
| DFR, FHD | Comfy-Org's DFR I2V, bench 01, 1920×1088, 121 → 241 f @ 48 | stage 1 72 s; **stage 2 72 min for 3 steps**; stopped by hand in stage 3 | — (no GPU error) | the stage-1 latent as a guide doubles the tokens at 1080p and the job spills past 16 GB — **not usable here** |
| DFR, Draft | the same at 1024×576 (stage 1 512×288) | 253 s · 9.7 GB | FaceSim 0.52 (plain Draft 0.63), edges 172 (380) | coherent, but it re-imagines the shot (dollies in, the harbour gone, more neon) and adds no detail at this size — **out**; the IC-LoRA and the temporal ×2 upscaler deleted (0.56 GB) |
| **enhancer on the GPU** | E2B on a second engine on the plain eager path (`--disable-dynamic-vram --disable-comfy-compiler --disable-cuda-graphs --disable-async-offload --highvram`) | **20 s with the load, then 4 s a prompt** (≈ 50 tok/s) | the same text as on the CPU, stopping on its own (182–278 words; the CPU's fp32 repeated to the limit) | **no fault** — the 15:22 fault was DynamicVRAM's per-token weight cast (comfy-aimdo's malloc graph, `cast_modules_with_vbar`), not text generation on ROCm as such |
| multishot: stills (18:35, rescored) | each shot's still at its cut | 261 s · 7.9 GB | drift to the take 12.8 · 25.9 · 49.2 levels; face to the take 0.62 · 0.15 · 0.66; to the close-up 0.33 · **0.51** · 0.77 | unifies the face, re-performs the takes |
| multishot: takes' ends | each take's first frame at its cut + its frame 72 (5 guides) | 361 s · 9.4 GB | drift 10.6 · 13.3 · 24.5; face to the take 0.78 · 0.24 · 0.80; to the close-up 0.28 · 0.22 · 0.77; cuts at 76, 159 | closer to the takes, the face across the cut lost again |
| multishot: takes dense | first frames at the cuts + frames 24, 48, 72 of each take (11 guides) | 382 s · 8.3 GB | drift **3.6 · 9.6 · 5.9**; face to the take 0.79 · 0.54 · 0.93; to the close-up 0.28 · 0.04 · 0.73; softer cuts (5.8 / 10.9 ×) | re-renders the takes — and their mismatch |

**Reading.** (1) **The more the pass follows the takes, the more it keeps their mismatch**: what multishot gives (one face across the cuts)
comes from letting the model re-perform each shot from its opening picture. As a finishing pass it therefore makes *new* takes, not a polish
of the old ones — offered beside them, the author keeping per shot whichever reads better (D197: each shot keeps its own versions). The pass
guided by each shot's opening frame (the 18:35 form) is the one worth building; dense guides cost 382 s for nothing. (2) **DFR is out** on
16 GB. (3) **The enhancer runs on this GPU in 4 s a prompt** on the plain path, in its own short-lived engine — never inside loom2's engine,
whose DynamicVRAM path faulted; three prompts are a small sample, a longer soak belongs to any build's acceptance.

### E68h, third run (2026-11-18 09:49–10:10): DFR with its settings researched — it works on 16 GB

The author: "most of the time … it was down to incorrect settings". Read against Comfy-Org's template (kept in the session's scratchpad) and
Lightricks' cards: (1) the template's size is **0.87 MP (≈ 1280×704)**, not 1080p — Lightricks' 1080p example is for a large card; at 1080p the
stage-1 latent as a guide plus a keyframe per second take the tokens past what fits and DynamicVRAM spills them (never refused), 24 min a step;
(2) Lightricks' DFR pipeline fixes the detailing IC-LoRA at **0.5** (the template 1.0); (3) the template feeds the start picture to every stage at
a **quarter** of the output size (320×176 for 1280×704); (4) the template's transformer is a ComfyUI int8 file (comfy-kitchen kernels — eager only
on this card), ours the bf16 cast to fp8 at load. Bench 01 (words: "… subtle handheld camera"), seed fixed, the IC-LoRA and the temporal
upscaler fetched again. `e68h_ltx25_more.py --cases dfr2`.

| Run | Time · VRAM peak | FaceSim · edges | Reading |
| --- | --- | --- | --- |
| plain two-stage 1280×704 @ 24 (E68e's route) | 236 s (cold) · 9.4 GB | 0.69 · 251 | holds the handheld framing; smooth, painted detail |
| DFR as the template, IC-LoRA 0.5, 241 f @ 48 | 349 s · 9.5 GB | 0.58 · 133 | **fits and runs** — but pushes in to a close-up, the hood slips back |
| DFR as the template, IC-LoRA 1.0 | 277 s · 8.6 GB | 0.54 · 129 | the same push-in: stage 1's doing, not the LoRA's |
| **DFR, IC-LoRA 0.5, the start picture at stage 1's size (640×352)** | **338 s · 9.5 GB** | **0.72 · 439** | **holds the shot as asked; real detail** — hair strands, freckles, the hood's weave with rain on it, the cranes' rigging (100 % crop, `dfr_crop_compare.png`) |

**Reading.** DFR's failures were settings: the size (FHD spills on 16 GB; 1280×704 runs in under 6 min at 9.5 GB) and the start picture fed at
a quarter size, which lets stage 1 wander from the first frame. With the picture at stage 1's own size and the IC-LoRA at 0.5 it is the best
image of the E68 runs at 1280×704 and 48 fps. **Proposed:** DFR as the *finishing* render of a take on LTX-2.5 (a take's "Final quality ▸",
720p @ 48 fps, ≈ 6 min), the plain two-stage kept for U12 when 1080p is needed; one bench is one bench — the build's acceptance runs the five.
The IC-LoRA and the temporal upscaler stay on disk.

## E71 — a take's pose read from its own frames (run 2026-11-19 17:57; PO5, F5)

The face pass needs a head track and a pose to drive Wan Animate; a take has neither (no Clay keypoints, no pose pass). The pinned engine's
core nodes over the take's frames in one batch: RT-DETR boxes the people, SDPose wholebody reads each box, SDPoseDrawKeypoints renders the
pose pictures, SDPoseFaceBBoxes the face boxes. `engine/spikes/e71_take_pose.py`; sheet `engine/spikes/out/e71/sheet.jpg`. The person a
face pass would follow: the widest head in the first frame, then the nearest head each frame.

| Take | Time · VRAM | People a frame | The followed person | Head box | Reading |
| --- | --- | --- | --- | --- | --- |
| RS6i bench-01, Wan Draft 832×480 × 81 (one woman turning to the camera) | 42 s (cold) · 2.7 GB | 1 | all 81 frames; nose + neck 82 %, eyes 100 % | 160–263 px, centre jumps 0.7 px median, 7.5 max | a steady track, the crops frame the head |
| Followed shot 2, the Post at 848×480 × 161 (three walkers, small faces) | 196 s · 3.85 GB | 2–5 (median 3) | the man with the newspaper, all 161 frames; nose + neck 100 %, eyes 100 % | 67–75 px, 1.0 median, 2.5 max | held through the walk; Nora beside him — the author must pick the face |

**Reading.** A take's pose and head track come cheaply from the engine's own nodes (≈ 0.5–1.2 s a frame, under 4 GB), steady enough for the
face pass's crops (the track jitters a pixel or two; head_boxes smooths over 9 frames). With several people the face to work on is the
author's pick. Not measured: the face pass itself on these crops, a person leaving and re-entering the frame, a crossing.

## E70 — DFR on an existing take (run 2026-11-18 14:03–14:11; D202)

DFR as tested in E68h generates the motion anew; as a post step it runs only its later stages on the take: the take at half the output size
encoded by LTX-2.5's VAE as the pixel IC-LoRA's reference (its own v2v use), ×2 by the spatial upscaler, the first frame in place, 3 steps with
the IC-LoRA at 0.5; optionally the temporal ×2. `engine/spikes/e70_dfr_v2v.py` (graphs contract-checked against the pin first); sheet and
100 % crops `engine/spikes/out/e70/`.

| Take → output | Time · VRAM | Drift to the take (grey levels, mean / max) | FaceSim to the take | Edges: take upscaled → DFR | Reading |
| --- | --- | --- | --- | --- | --- |
| LTX-2.3 Draft close-up 1024×576 × 121 @ 24 → 1280×704 | **116 s** · 8.3 GB | 4.6 / 5.0 | **0.83** | 91 → 105 | finer lashes, skin, teeth; the take's motion kept |
| the same + temporal ×2 → 241 @ 48 | 255 s · 7.8 GB | 7.1 / 9.0 | 0.73 | 91 → 99 | drifts more — the 48 fps stage is not worth it here |
| Wan 2.2 Draft 832×480 × 81 @ 16 → 1216×704 | **64 s** · 9.1 GB | 5.9 / 7.3 | 0.73 | 370 → **606** | clearly sharper (braids, freckles, the compass, the rigging) — **but invents small details** (a red trim on the collar, another neckline) |
| Wan Animate performance 832×480 × 73 @ 16 → 1216×704 | **53 s** · 9.6 GB | 4.1 / 4.3 | 0.47 (small face) | 212 → 281 | cleaner folds and shoes, a crisper face; the same walk |

**Reading.** DFR's detail stage is a real post step: it keeps the take's motion (4–6 grey levels from it) and adds detail in about a minute for
a Draft take, under 10 GB. It is generative — it can change small design details (a collar), so it belongs as a layer the author compares and
hides (D203), not as a silent upscale. The temporal stage is not worth it as a post step. Measured on three takes; a long take (20 s), a take
with several people and the frame-to-frame flicker of the added detail not measured.

## E69 — a clay shot from a few key poses (run 2026-11-18 13:23–13:40)

The author's idea: pose the clay at a few moments only, a still of each, and let a video model fill the motion between them, steered by the
words — instead of animating every movement by hand. `engine/spikes/e69_clay_keys.py`; sheet `engine/spikes/out/e69/sheet.jpg`, the
crouch → stand stretch frame by frame `inbetween_k0_k1.jpg`. Keys (one woman, the bench's rooftop): K0 crouching (bench 03's start), K1 standing
(bench 03's end), K2 turned to point across the city — an edit by instruction of K1 (Qwen-Image-Edit 2509, the product's Instruct, 46 s); in the
build the keys would be Clay's stills of the posed clay. 5 s: K0 at 0, K1 at 2.3 s, K2 at 5 s.

| Run | Time · VRAM | Pose at the keys (PCK) | Between the keys | Reading |
| --- | --- | --- | --- | --- |
| LTX-2.3 Draft, K1 / K2 as beats (the product's builder), words describing the movement | 181 s · 9.5 GB | 1.0 · 1.0 · 1.0 | one figure 15/15; jumps ×4.7 | stays crouched a second, then rises in a third of a second with a cloak flourish; turns and points — reads, but abrupt |
| the same, bare words ("a woman on a rooftop at night, the wind in her cloak") | 157 s · 9.6 GB | 1.0 · 1.0 · 1.0 | 15/15; **jump ×187 at frame 5** | **snaps** to standing at frame 5 — without words for the movement the model jumps to the next key |
| **LTX-2.5 Draft, K1 / K2 as guides**, the same words | 328 s (cold load) · 10.4 GB | 1.0 · 1.0 · 1.0 | 14/15; jump ×16.8 at 55 | **the most natural in-between**: weight shifts, she steps up and rises over a second and a half; a small settle into the exact key pose |
| Wan 2.2 first + last frame, K0→K1 then K1→K2 (41 f each at 16 fps), words per segment | 158 s · 9.3 GB | 1.0 · 1.0 · 1.0 | 10/10; ×3.2 | rises gradually, but the figure grows towards the camera and back between the keys; 832×480 at 16 fps |

**Reading.** (1) **It works**: every route hits every pose it is given and keeps one figure between them — the keys pin the poses, the model
performs the way between. (2) **The words make the motion**: they must describe what happens between the keys, in order; bare words make the
model cut to the next key. (3) **LTX-2.5 with guides moves best**; LTX-2.3 with beats is the product's today and reads; Wan's chain wanders in
scale. (4) Measured on one shot with three keys over 5 s; larger moves, walking across the frame, two characters and keys from real clay are
not measured. **Proposed:** a Process kind *From keys* — the clay posed at a few moments (Clay's keyframes), a still of each made and refined
by the Still's model, the clip by LTX with the keys as guides at their frames and the shot's words describing the movement between them (the
enhancer could write those words from the keys, D201).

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
