<!-- markdownlint-disable MD013 -->
# loom2 · proto03_frames — a bench to work on animations frame by frame

Written 2026-12-08, after PO5c-3 and D221 ([journal](../proto01/90-journal.md) 2026-12-08 14:15;
[decision log](../proto01/13-decision-log-and-open-questions.md) D220, D221).

**Why.** PO5c-3's runs of Lip-sync over everything below showed several faults:
- the mouth spoke on the line, but Nora stayed expressive outside it;
- tuning the chain (D220) drew a hand over her face in some runs;
- Wan Animate varied at the same seed.

The author: *not solutions to specific problems, only the tools to help fix them — a bench where we can work with animations frame by frame,
including lip-sync correction frame by frame.*

**Status:** a study. Nothing is built.
- **Answered 2026-12-08** → **D222**: FQ1 (b), its own top-rail place; FQ7, the hand tools first; FQ4 + FQ8, a model places the words
  first and E82 may fetch one; FQ5 (c), the mouth chart World first.
- **Answered later the same day:** FQ2 (a), one step per session; FQ3 (a), strokes kept. **FB0 built 2026-12-08 15:57** (03 §4; screenshots in [img](img/)); **FB1 built 2026-12-09 07:32** (03 §5: paint, clone in time and place, the eraser, the edit list; PO5c's hand cloned away on the real frames); **FB2 built 2026-12-09 08:03** (03 §6: hold, replace, slip, drop and fill, before any paint); **FB3 built 2026-12-09 08:33** (03 §7: a frame in Edit with its neighbours, put back as a Picture entry); the hand tools are done; **FB4 built 2026-12-09 09:13** (03 §8: make again here — a keyed region over a range through Repair, Clean up, Face or Lip-sync, laid inside the region only, under the paint; rig on Followed shot 2) — **E82 measured 2026-12-09 16:27** (03 §9: the words placed by the wav2vec2 already on disk, within a frame at 16 fps; a mouth chart from Edit's AI, about six of nine shapes usable; LatentSync the most natural of the three ways, the 2D paste exact but flat, Wan Animate does not follow a lane; the hand comes from S2V) — **FQ6 answered: all three ways** (D223); **FB5 built 2026-12-10** (03 §10: the words placed by the aligner and moved by hand, the mouth chart in World, the mouth lane, the paste, the head following the lane, LatentSync); the rig, stopped once by a GPU fault after a driver update, resumed with no fault: the paste follows the lane exactly but flat, the head following the lane follows it but redraws her face, LatentSync moves gently on a soft head); **FB6 built 2026-12-10** (03 §11: the bench opened from a Post-graph node, a shot's take and a Bin clip, written back as a Frames bench node, a new take of the shot, a clip beside it). **The plan's waves FB0–FB6 are all built.**
- **Open:** none.

## The documents

| | What |
| --- | --- |
| [01](01-what-exists.md) | What loom2 has frame by frame today, place by place; what EffectCraft has and loom2 does not use (Paint with clone in time, Roto Brush, Timewarp); PO5c's faults as the test case |
| [02](02-the-bench.md) | The bench: what it opens, the screen, the tools (paint and clone, frames, Edit and back, make again here, lip-sync frame by frame), where the work lives, what it is not |
| [03](03-plan.md) | Waves FB0–FB6 and spike E82, their order and size, how each is checked |
| [04](04-questions.md) | FQ1–FQ8, each with a recommendation |

## How this folder is kept

- The author's answers go into [04](04-questions.md) under each question. A direction they set becomes a D-number in the decision log
  before the work.
- A wave's row in [03](03-plan.md) gets ✓ and its journal time when it closes, and this README's status follows.
- The PO5c-3 rig (`engine/spikes/po5c_rig.py`, the runs in `engine/spikes/out/po5c*`) is the bench's test case. FB4's and FB5's rigs fix
  those runs' faults by hand.
