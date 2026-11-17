# Video models — study (2026-11-14)

The author asked (2026-11-14): *"we should run a spike to enrich our video models — make an inventory on how many different functions we
use video models (I'm assuming wan2 is used everywhere…), then check if we can use any other model for the same function; also an
inventory of use cases where other models can work beyond Wan / the current functionality."*

This is a desk study: code read at c3d2695 and the pinned engine (ComfyUI v0.39.0) read for its native nodes. No new model has been run yet.
Every number marked *measured* is from the journal; everything else is a vendor or community figure until the spike measures it on the
RX 9070 XT (house rule 1). Licences are read against EU terms (D17).

## The short answers

- **Wan is in 11 of the 15 places loom2 makes video** — not all of them. LTX-2.3 runs 7 (beats, the guided stage clip, the plate along the
  path, the creative pass, extend), MiniMax H3 2 (free image to video and first + last frame — behind the licence question, D199).
  Details: [01](01-current-functions.md).
- **The pinned engine already runs far more than loom2 uses.** Without a custom node or a pin bump: H3's reference-to-video (up to 9
  pictures, clips and voices), H3's guides at any frame and its ControlNet (depth, pose, inpaint); Wan's VACE, Phantom, Move (motion drawn as
  paths), Track, Fun Control / Fun InP, HuMo, InfiniteTalk, Animate 2 and Dancer; Kandinsky 5; LTX-2.5's encoder.
- **Every one of the 15 functions has at least one candidate** besides the model it runs today ([01](01-current-functions.md) §2), and
  **13 new uses** are open ([02](02-new-uses.md)) — the strongest: characters from their Cast references without a start still, motion drawn
  as a path with the mouse, Speaking beyond 4.8 s of English, fixing one thing inside a take, sound made with the clip.
- **Spike E68** measures them in seven parts, cheapest first — the first one needs no download at all (H3 is on disk)
  ([03](03-candidates-and-spike.md)).

## Reading order

| File | Contents |
| --- | --- |
| [01-current-functions.md](01-current-functions.md) | the 15 functions that make video today (F1–F15): where, which model, what was measured; then the other models each could run on |
| [02-new-uses.md](02-new-uses.md) | uses beyond today's (U1–U13): what the author would get, which models, which loom2 surface |
| [03-candidates-and-spike.md](03-candidates-and-spike.md) | the candidate models (licence, engine support, 16 GB fit) and spike E68's parts, order, measures and downloads |
| [04-e68-results.md](04-e68-results.md) | spike E68's results, part by part (E68a measured 2026-11-14) |

## Questions for the author

1. **H3:** tick it at the next start (D199) — E68a runs on it and needs no download.
2. **Speaking in German:** is a German line a must? S2V is English-only (E18); InfiniteTalk and HuMo claim to be language-independent —
   E68b would test a German line first if so.
3. **Downloads:** E68b–g fetch weights (sizes confirmed before each fetch, losers deleted after, as in the E10–E14 approval). Approve the
   whole list, or part by part?
4. **The order** in [03](03-candidates-and-spike.md) §3 — anything to move up?

## Answers (the author, 2026-11-14)

1. **H3:** consider it ticked — set in the app's settings (`h3_licence_confirmed`, answered) without a start.
2. **German:** optional — E68b measures English first; a German line is an extra, not a gate.
3. **Downloads:** approved all at once (licences read before each fetch, losers deleted after).
4. **The order:** explained (the parts can run in any order; cheapest first was the proposal) — answer owed.
