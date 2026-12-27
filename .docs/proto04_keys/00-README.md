# proto04_keys — from clay to a shot through keys

Started 2026-12-16 (the author): *"I think we have an ok suite to establish a clay (for now), but bridging clay into a shot is not well defined
yet. I'd like to produce snapshots from clay easily, then edit the images with edit — then they could be a good basis for multishot."*
It reopens the decision log's Q33 (multishot's form, parked 2026-11-18) and proto03 Q11 (a sketch layer over the blocking, "later, as its own
study").

**Status 2026-12-16: a study — documents only.** Nothing is built or decided until the author answers 05; the spike in 03 waits on the
author's go for the GPU.

## The idea in one line

Pose the shot in Clay; take a **snapshot** at any frame (a *key*); make each key a finished picture (Redraw, then Edit by hand or by
instruction, and a sketch over it to say what happens); the shot's take is made **from its keys** (one shot), and a range of shots is made
**in one pass** (multishot), its cuts on the keys, cut back into one take per shot.

## Why this is worth doing (measured)

- **E69** (2026-11-18, `.docs/video_models/04-e68-results.md`): three keys of one woman (crouch, stand, point — the third an Edit by
  instruction) over 5 s. Every route hit every key (PCK 1.0); **LTX-2.5 with the keys as guides moved best** (a natural rise over 1.5 s);
  the words must describe the movement between the keys or the model jumps to the next one.
- **E68h** (2026-11-17): three shots in **one LTX-2.5 pass** with each shot's still placed at its cut — the cuts land on the frame (79 / 162
  for 80 / 160), each shot starts on its picture, the face carries across the cuts (0.51 to the close-up's face against 0.14 as separate
  clips), 261 s and 7.9 GB for 10 s at Draft.
- **E85** (2026-12-16, 03): keys from real clay — every clip model hit every key it was given; **LTX-2.3 beats** were the smoothest and
  fastest, the clay's depth kept Clay's framing against wrong keys, and one pass held its cuts only with first keys at the cuts. The keys
  themselves were the weak link: a close-up drawn wide, a coat that changed between keys. Not measured yet: two characters.

## Reading order

| File | What |
| --- | --- |
| [01-what-exists.md](01-what-exists.md) | what loom2 already has for each step, with the code that does it |
| [02-the-flow.md](02-the-flow.md) | the proposed flow screen by screen, and the clicks it takes |
| [03-spike-e85.md](03-spike-e85.md) | the spike that settles the model and the guides before the build |
| [04-plan.md](04-plan.md) | the waves KY0–KY5 |
| [05-questions.md](05-questions.md) | the author's decisions (KQ1–KQ9), each with a recommendation |
| [07-spike-e88.md](07-spike-e88.md) | spike E88: weaker inner keys in a multishot pass (D251) |
| [08-try-it.md](08-try-it.md) | a short click-through for the author on char01 (keys, From keys, one pass) |
| [09-h3-keys-and-references.md](09-h3-keys-and-references.md) | E91: MiniMax H3 through keys beside LTX, and H3 from reference pictures (measured, nothing built) |
| [06-curves-and-words.md](06-curves-and-words.md) | between the keys: curves in Clay (trails, smooth keys, curves for figures) and words for each gap; spike E86; waves CV1–CV3, WG0–WG1; KQ10–KQ13 |

After this study, as the author asked: D240 (fingers as joints in the pose editor) and D239 (groups of a scene's things).
