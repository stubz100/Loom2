# 04 — Spike E68: results

Each part as it is measured; the verdicts become decisions only after the author's look. Sheets in `engine/spikes/out/e68*/` (not in git).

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
