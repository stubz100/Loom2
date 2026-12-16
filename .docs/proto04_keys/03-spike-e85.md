# 03 — Spike E85: keys from real clay, one shot and one pass (measured 2026-12-16)

E69 used the bench's pictures as keys and one shot; E68h used stills and no clay. E85 joins them on a real scene before the build picks a
model. **GPU: one job at a time, stop on the first fault (rule 10); the author's go first.** Weights: none new (LTX-2.5 and its conv VAE,
LTX-2.3 and its IC-LoRA union, Klein 9B and Qwen-Image-Edit are on disk).

## The material

Followed (propo02) shots 1–3 — one woman, a street, a walk, a turn and a look back — each with three keys taken from its clay through its
camera (start, middle, end), drawn by Klein 9B (Redraw), and one key per shot edited by instruction (Qwen-Image-Edit, as E69's K2: a change
the clay does not show, e.g. "she raises her hand to her hood").

## Cases

| Case | What | Answers |
| --- | --- | --- |
| a. **LTX-2.3 beats** (the product today) | each shot alone, its keys as beats, the gap words | the bar |
| b. **LTX-2.5 guides** | each shot alone, its keys as guides (E69's chain) | does E69's lead hold on clay keys and a walk? |
| c. **LTX-2.5 guides + the clay's depth** | b with the clay's depth sequence as a second guide (IC-LoRA) | does Clay's blocking between the keys survive (KQ7)? |
| d. **one pass** | the three shots in one LTX-2.5 pass, every key at its place, the cuts at the shots' first keys, the screenplay | E68h's cuts and face carry with denser keys; time and VRAM for 3 shots × 3 keys |
| e. **one pass, keys at the cuts only** | d with only each shot's first key | how much the inner keys add in a pass |

## Measures

The pose at each key's frame against the key (SDPose, PCK at 0.1 — E69's); the figure between the keys (one person, mean keypoint
confidence every 8th frame, the largest jump over the median); the clay's pose between the keys against the clip's (c: does it follow the
blocking); the cuts' frames and the face across them (FaceSim to the close-up — E68h's); the edited key's change kept in the clip; time and
VRAM peak per case. A sheet per case and a side-by-side video with the shots' cuts.

## What it decides

KQ4 (the model for *From keys*), KQ7 (the clay's motion as a guide too), KQ8 (keys inside a pass), and whether the windows of KQ6 hold at
3 shots × 3 keys on 16 GB.

## What ran (2026-12-16 14:44–15:49, journal 15:51)

Two departures from the plan above, both forced:

- **The material.** Followed's project is no longer on disk, so the scenes were built in a scratch copy of stubz001 (the author's own
  projects untouched): char01's shell on a block floor before a block wall, three shots — 1 crouch → stand → point (35 mm, full figure),
  2 stand → walk → wave (35 mm), 3 look left → stand → point (70 mm, head and shoulders) — each with keys at the clip's frames 0 / 56 / 112
  and its depth sequence (1024 × 576, 113 frames, 24 fps). Keys drawn by Klein 9B (the Still's clay method, char01's hero picture as the
  reference); key 2 of each shot edited with Qwen-Image-Edit ("pull the hood back with both hands", "carry a red umbrella, closed, in her
  left hand", "smile with her eyes closed").
- **Case c** is **LTX-2.3** beats + the clay's depth through the IC-LoRA union, not LTX-2.5: the union IC-LoRA is LTX-2.3's; LTX-2.5 has
  no depth guide on disk.

One job at a time, the engine started and stopped by the script; **no GPU fault**. Script `engine/spikes/e85_clay_keys.py`, everything in
`engine/spikes/out/e85/` (sheet_keys, sheet_shots, sheet_pass, an mp4 per clip, results.jsonl).

## Results

**Keys (Klein 9B, ≈ 14 s each warm; edits ≈ 19 s).**

- Full-figure shots (1, 2): the clay's pose and the camera held in all six keys; the room was drawn from the words (windows, cubes).
- **The close shot (3) failed**: Klein drew two of its three keys as a *wide* shot of the room, and one of them with the clay figure left
  standing beside her as a grey statue; the third key is close but keeps the clay's forearm as grey clay. Klein's clay method does not hold
  a 70 mm framing of a head.
- **The costume drifts between keys**: shot 1's last key put her in a dark coat and jeans (the others a grey raincoat). Each key is drawn
  alone, so nothing ties one key's look to the next.
- Edits: the hood worked; "a red umbrella in her left hand" gave one in each hand; the smile edit kept the wrong (wide, two-figure) key.

**Each shot alone** (113 frames, 4.7 s; PCK at 0.1 at the three keys; one figure in the frames between; jumps = the largest frame-to-frame
change over the median):

| Case | Time per shot | VRAM | PCK at the keys (shots 1 / 2 / 3) | Jumps (1 / 2 / 3) | By eye |
| --- | --- | --- | --- | --- | --- |
| **a** LTX-2.3 beats | 132–161 s | 9.7 GB | 1,1,1 · 1,1,1 · 1,1,0.83 | ×9.8 · ×4.6 · ×6.8 | the smoothest: shot 1's coat change becomes a slow morph, the walk and wave are clean; shot 3 jumps wide → close → two women → close, following its wrong keys |
| **b** LTX-2.5 guides | 325–389 s | 10.5 GB | 0.94,1,1 · 1,1,1 · 1,0,0.83 | ×73.7 · ×23.8 · ×8.9 | moves well between the keys but *cuts* to a key it can't reach (shot 1's coat change is a hard jump); 2.4× a's time |
| **c** LTX-2.3 beats + clay depth | 170–177 s | 9.8 GB | 1,1,1 · 1,1,1 · 1,0.06,0.92 | ×56.5 · ×27.8 · ×44.1 | **the only one that keeps Clay's camera**: shot 3 stays a close-up all through, overruling the wrong wide keys (hence key 2's PCK 0.06); a snap at the start of shot 1 (crouch to stand in a few frames) |

Every case keeps one figure between the keys (9/9) in every shot; the walk, the wave and the edited umbrella carry through.

**Three shots in one LTX-2.5 pass** (241 frames, 10 s, cuts asked at 80 / 160):

| Case | Time | VRAM | Cuts found (strength) | PCK at the keys (shots 1 / 2 / 3) | By eye |
| --- | --- | --- | --- | --- | --- |
| **d** every key at its place (8 guides) | 929 s | 9.5 GB | none clear (199, 239 at ×2.6 / ×2.3) | 1,1,0.17 · 1,0.78,1 · 0.28,0.31,0.42 | the shots melt into each other — shot 2's middle is shot 3's close-up, shot 3 opens on a duplicate figure; no cut |
| **e** first keys at the cuts (2 guides, E68h) | 400 s | 9.7 GB | 76, 163 (×12.5, ×18.6) | 0.94,0.39,0.22 · 1,0,0.78 · 1,0,0 | real cuts within ±4 frames, one woman and one coat across all three shots; inside a shot the inner keys are not followed (they weren't given), shot 3 goes close from the words |

## What it says

1. **Drawing keys is the weak link, not the clip.** Every clip model hit every key it was given; what went wrong (the wide close-up, the
   statue, the coat) was wrong in the keys already. Keys need to be looked at and fixed before a clip is made — the Edit round trip of
   KY2 is necessary, not a nicety — and the close framing needs a key drawn more tightly bound to the clay (a spike of its own: the clay
   method at 70 mm, or a crop drawn at full-figure size).
2. **KQ4 — the model for *From keys*: LTX-2.3 beats.** It is as exact at the keys as LTX-2.5, smoother between them on clay keys, 2.4×
   faster and already in the product. E69's lead for LTX-2.5 doesn't hold here: on keys that disagree it cuts instead of moving.
3. **KQ7 — Clay's motion as a guide: yes, as a switch.** The clay's depth keeps the shot's framing and blocking even against wrong keys
   (shot 3), at ≈ 10 % more time; it costs smoothness at the start of a move. On by default for close shots is the case it rescued.
4. **KQ8 — keys inside a pass: first keys at the cuts only.** Every key in one pass (d) loses the cuts and mixes the shots; first keys at
   the cuts (e) gives real cuts and the same woman and coat across shots — the continuity per-shot clips don't have (shot 1's coat).
   A pass is for continuity across cuts; the shot's own keys are kept by its own take.
5. **KQ6 — windows**: 3 shots / 10 s fit at 9.7 GB (e) in 400 s; d's 8 guides took 929 s at 9.5 GB — guides cost time, not memory.
