# 09 · E91: MiniMax H3 for From keys, and from reference pictures

Run 2026-12-27 10:45–11:06 on the scratch copy's engine, one job at a time, no GPU fault (written 2026-12-27 11:07). The author asked for it: *From keys* makes
a clip from several pictures on LTX; "H3 could be included there". Script and bars (set before the run): `engine/spikes/e91_h3_keys_refs.py`; numbers and clips
`engine/spikes/out/e91/` (not in git). LTX's rows are E85's of 2026-12-16 on the same nine drawn keys, words and size; they were not run again.

## H3 through keys (the first + last frame transformer the app already has, `MiniMaxH3AddGuide` for each later key)

| Shot (keys at 0 / 56 / 112, 1024×576) | H3 | LTX-2.3 | LTX-2.5 |
| --- | --- | --- | --- |
| 1 · crouch, stand, point | 253 s (cold) · pose 1.0 / 1.0 / 1.0 | 161 s · 1.0 / 1.0 / 1.0 | 349 s · 0.94 / 1.0 / 1.0 |
| 2 · stand, step, wave | 204 s · 1.0 / 1.0 / 1.0 | 132 s · 1.0 / 1.0 / 1.0 | 325 s · 1.0 / 1.0 / 1.0 |
| 3 · a middle key with another framing and a second figure | 204 s · 1.0 / 1.0 / 1.0 | 134 s · 1.0 / 1.0 / 0.83 | 389 s · 1.0 / 0.0 / 0.83 |

- Every bar passed: ≤ 300 s, 9.2 GB at most, the poses at 1.0 (bar 0.90), one figure in 26 of 27 frames between.
- **By eye** (`img/e91-h3-against-ltx.jpg`): shots 1 and 2 move from key to key in one framing. LTX-2.3 pushes in and out between the same keys, LTX-2.5 holds
  one key and snaps to the next. Shot 3's keys do not belong together (E85's drawing): all three models cut to them; H3 cuts cleanly at 42 and 57.
- What differs between the keys themselves (blocks, umbrellas, a coat's colour) appears within a few frames on every model.
- **Ten seconds on four keys** (864×480, 243 frames, 316 s): 1.0 at all four; the room and the figure hold to the end, where E68a's ten seconds from a start frame
  alone drifted after five. Two small jumps (frames 50 and 186). Her face is small here: a close shot over ten seconds is not measured.
- The node takes **no strength** per key; 24 fps and lengths of 17k + 5 frames are fixed.

## H3 from reference pictures (Ref2VA, 4 turbo steps, 864×480, no start picture)

| Run | Time | Face to her portrait | Bars |
| --- | --- | --- | --- |
| her two pictures, on a quay, facing the camera | 96 s · 8.8 GB | 0.66 mean, 0.60 lowest, a face in 16 of 16 | **pass** (0.45) |
| her two pictures and the bookshop's | 95 s · 9.8 GB | 0.34 mean, a face in 10 of 16 | **missed**: she comes in with her back to the camera and turns round late |

By eye (`img/e91-h3-references.jpg`) the bookshop is the picture's own — its shelves, desk, lamp and window — and she is herself once she turns. The words
asked for her facing the camera from the start; the model did not follow that. One seed each.

## Decided: D278 (the author, 2026-12-27), built after D277 — KY6 and KY7 of 04

1. **H3 as From keys' third model**, its form without the strengths, its limits shown.
2. **A node of its own, *Clip from references*:** up to nine pictures — a character's, a place's — each named in the words, no start picture. `full` only, behind H3's
   licence confirmation (D192).

## Built: KY7, *Clip from references* (2026-12-28)

`scripts/ky7_rig.py` through the app on the scratch copy, one seed each, no GPU fault. The bars are E91's; the bookshop's words were changed (a closer view, a
simpler thing to do), because E91's words missed the likeness there.

| Run (5.2 s, 4 steps) | Time | Face to her portrait |
| --- | --- | --- |
| the woman alone, two pictures, 864×480 | 132 s, engine started cold | 0.61, a face in 16 of 16 |
| in the bookshop, three pictures | 117 s, engine started cold | 0.57, 16 of 16 |
| two pictures at 1024×576 | 145 s | 0.73, 16 of 16 |
| three pictures read at their full size | 111 s | 0.60, 16 of 16 |
| nine pictures, three of them called | 173 s | 0.55, 15 of 16 |
| two pictures named in the list, not called in the words | 91 s | 0.60, 16 of 16 |

- In the bookshop she still starts turned away and faces the camera within the first second, in all three runs; the words asked for her face throughout.
- At 1024×576 the cloak drifts from green to brown and a dark smudge comes in at the top left near the end. 864×480 did neither.
- Pictures the words do not call and that carry no name changed nothing that could be seen; they cost time.
- The memory's peak was not recorded in these runs (E91: 8.8–9.8 GB at 864×480).
