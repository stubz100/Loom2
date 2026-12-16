# 03 — Spike E85: keys from real clay, one shot and one pass (proposed)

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
