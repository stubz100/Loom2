# 07 — Spike E88: weaker inner keys in a multishot pass

2026-12-17, after D251 (the author: "accept the recommendations, run the spike for weaker inner keys"). Script
`engine/spikes/e88_weak_inner_keys.py`; outputs in `engine/spikes/out/e88/` (`sheet_pass.jpg`, `jumps.jpg`, an mp4 per pass).

## What ran

E85's three shots and drawn keys (the edited key in its place) and its screenplay, one LTX-2.5 pass of 241 frames (1024×576), the cuts
asked at 80 / 160, each shot's keys at its 0 / 40 / 79. The first keys always at full strength; the inner keys:

| Pass | Middle key | Last key |
| --- | --- | --- |
| w3 | 0.3 | 0.3 |
| w6 | 0.6 | 0.6 |
| m10 | 1.0 | not placed (was the key one frame before a cut what lost E85 d's cuts?) |

One job at a time in one engine session, no fault (20:27–20:48).

## Results

| Pass | Time | VRAM | Cuts (where the picture changes most) | Pose at the inner keys (PCK, shots 1 / 2 / 3) | By eye |
| --- | --- | --- | --- | --- | --- |
| E85 e (first keys only) | 400 s | 9.7 GB | 76, 163 | 0.39·0.22 / 0.00·0.78 / 0.00·0.00 | real cuts; the inner keys not followed |
| E85 d (every key at 1.0) | 929 s | 9.5 GB | none (largest change ×2.5) | 1.00·0.17 / 0.78·1.00 / 0.31·0.42 | the shots blend |
| **w3** | 550 s | 9.4 GB | 78, 158; a dissolve into a close-up at 183–184 | 0.33·0.22 / 0.00·0.72 / 0.00·0.00 | as e: the keys at 0.3 are ignored |
| **w6** | 274 s | 9.6 GB | 78, 158; jumps inside shot 3 at 185 and 239 | 0.78·0.22 / 0.83·0.78 / 0.19·0.75 | real cuts, and the inner keys followed in shots 1 and 2; shot 3 snaps between its keys |
| **m10** | 292 s | 9.6 GB | none (largest ×5.9) | 1.00·0.17 / 1.00·0.78 / 1.00·0.33 | the cuts lost again, two women at once (frames ≈ 60, 199), the umbrella in both hands |

PCK at 0.1 (1.0 = the pose of the key). The cuts are the largest frame-to-frame changes (×median); every pass's first cut lands about two
frames early (76–78), so a shot's last key, asked at its frame 79, already falls in the next shot — its low score in every pass is that,
not the key being ignored.

## What it says

1. **0.3 does nothing; full strength loses the cuts.** m10 answers E85 d's question: it is the inner keys' strength, not a key next to the
   cut, that turns the cuts into blends (and brings doubles).
2. **0.6 keeps the cuts and follows the inner keys where the keys agree** (shots 1 and 2). Where they disagree (shot 3's keys, E85's
   failed close-up: a wide key, a statue, a close one) the pass jumps between them — extra cuts inside the shot.
3. **A shot's last key belongs a few frames before its cut** (the cut comes ≈ 2 frames early).
4. One run per strength, one seed, keys from E85 (drawn before D248's one seed, shot 3's keys wrong); LTX varies between engine sessions
   (all three passes here ran in one). A second run on good keys (one seed, a right close-up) would confirm 0.6 before it is a default.

Recommended for KY5: the inner keys as a setting of the pass (*inner keys' strength*, 0 = only the first keys), the last key kept ≥ 4 frames
before a cut; the default is the author's call (KQ14).

## E89 — the second run, on good keys (2026-12-17)

The same script (`--keys e87 --last 75 --out e89 --cases f0,w6`): E87's keys of the same three shots, each drawn with one seed (D248; shot
3's close-up framed right), no edited key; a shot's last key at its frame 75 (the cut ≈ 2 frames early); f0 (first keys only) and w6 (inner
keys 0.6) in one engine session, no fault (20:52–21:03). `engine/spikes/out/e89/` (`sheet_pass.jpg`, `compare.jpg`, an mp4 each).

| Pass | Time | VRAM | Cuts (×median) | Pose at the keys (PCK, shots 1 / 2 / 3, all three keys) | By eye |
| --- | --- | --- | --- | --- | --- |
| f0 | 274 s | 8.7 GB | 79 ×2.8, 158 ×3.3 | 1.0·0.33·0.44 / 1.0·0.00·0.28 / 1.0·0.00·0.00 | soft cuts — the camera drifts into the next framing; the inner keys not followed |
| **w6** | 279 s | 9.9 GB | **77 ×58, 158 ×78** | **1.0·0.89·0.94 / 1.0·0.94·0.89 / 1.0·0.80·1.0** | clear cuts, every key followed (the crouch, the rise, the wave, the close-up's point), one look; small hand jerks in shot 3 around its keys |

**KQ14 answered by the evidence (05's recommendation c): the inner keys' strength defaults to 0.6.** On keys that agree (one seed, framed
as the shot), 0.6 gives the cuts and the keys both; on keys that disagree it jumps between them (E88), which the sheet's help says. 0
stays one click away.

## KY5's rig and the words (2026-12-17)

Through the product (D251, D252: `engine/spikes/ky5_rig.py`), shots A and B in one pass glided from one framing into the next instead of
cutting (the change at the cut ×2 of the median) — with keys at 0.6 and with each key's own strength alike. The screenplay the plan wrote
was thin: the scratch copy's shots have no description, so each shot's action fell back to its name ("Shot 1: E85 A · she rises. Cut to
shot 2: E85 B · she walks and waves."). The same pass with the words typed as in the sheet, naming each shot's framing ("Shot 1, wide: … Cut
to shot 2, from her left: …"), **cut hard at 119 (×53), the split landing on it**. The sheet's ? now says so; the screenplay naming each
shot's framing by itself (from its camera) is a follow-up.

**D253 (2026-12-18):** the plan's screenplay now names each shot's framing from its camera ("Shot 1, wide shot, from the front: … Cut to shot 2,
full shot, three-quarter on char01's right: …"); the same pass with those automatic words, nothing typed, **cut hard at 119 (×50)**, 326 s.

## E90 — a later pass led in by the previous pass's last frames (2026-12-18)

`engine/spikes/e90_pass_lead.py`, outputs in `engine/spikes/out/e90/` (`e90.jpg`, an mp4 each). Shot C's pass made twice on LTX-2.5 through
the product's graph (`build_i2v`; the lead allowed on LTX-2.5 in the spike's process only), one engine session, the same seed, no fault:

| Pass | Time | VRAM | Cut | Face against the A + B pass's B piece | By eye |
| --- | --- | --- | --- | --- | --- |
| none (C alone, as planned) | 141 s | 9.3 GB | — | 0.079 | the hair turns white mid-shot, as C's own keys have it (E87) |
| **lead** (the A + B pass's last 9 frames pinned at frame 0, the cut to C at 9) | 154 s | 10.0 GB | **10** (trimmed there) | 0.151 | **the hair stays the A + B pass's brown through the whole shot**; the keys' moves kept (the point at the end) |

FaceSim's reference is small (B is a full shot, the face ≈ 60 px), so both scores sit below its "same person" band; the lead about
doubles it, and the hair — the clearest difference between the passes — follows the lead. A lead costs ≈ 13 s and 0.7 GB.

What it says: a later pass led in by the previous pass's last frames carries the look across the window's edge. To build it, a pass
waits for the one before it (its lead is that pass's frames): the windows run in a chain rather than side by side in the queue, LTX-2.5
needs the lead in its spec (`extend_lead = 9`, as LTX-2.3 has), and the lead is trimmed at the real cut when the pass is split.
