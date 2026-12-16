# 01 — What loom2 already has (2026-12-16, at ae23fbb)

Most of the parts exist; what is missing is the thread through them. Each step of the idea, what does it today and what is missing.

## 1. A snapshot of the clay at a frame

| Exists | Where |
| --- | --- |
| Clay's **Still** (Scene mode) makes a picture of the scene **at the playhead's frame** through the shot's camera: the scene's passes (clay, pose, depth…) rendered by the page, then Klein 9B redraws the clay pass as a finished still (`stage_shot`, method *clay* — or *pose* with RefControl). The still remembers its frame (`recipe.frame`). | `frontend/src/suites/stage/stageStore.ts` (`refreshShotPreview`, the still's job), `orchestrator/loom2/recipes.py` `StageShot` |
| The **Draft graph** can do the same as nodes: *Scene pass* → *Frame* (any index of the sequence) → *Redraw*. | `orchestrator/loom2/nodegraph/kinds.py` (`scene_pass`, `frame`, `redraw`) |

**Missing:** a *snapshot* as an act of its own — one click at the playhead that keeps the clay picture as a **key of the shot** (its
frame, its passes), before any model runs. Today a still is a generation, and the shot does not list its stills as keys.

## 2. A key made into a finished picture

| Exists | Where |
| --- | --- |
| *Redraw* (Klein 9B, ≈ 8 s warm, D186's model cards) turns a clay picture into a still that keeps the blocking. | `kinds.py` `redraw`, `StageShot` |
| **Edit** opens any picture from the Bin (*Open in Edit*), as a free edit saved beside it; AI Fill, Instruct (Qwen-Image-Edit 2509), Refine, the hand tools. E69's third key was made this way (46 s). | `frontend/src/ui2/world/editAnywhere.ts`, `frontend/src/suites/edit/` |
| The **Frames bench** has a round trip: *Open frame N in Edit*, and the saved picture comes back as that frame. | `frontend/src/ui2/frames/framesStore.ts` (`openInEdit`, `back`) |

**Missing:** the same round trip for a key. An edited still saved in Edit is a new picture in the Bin with no frame and no shot; nothing
puts it back as the key it came from.

## 3. A sketch over the key (proto03 Q11 — already built, K5)

| Exists | Where |
| --- | --- |
| Clay's **sketch layer** (K5, D212): Grease Pencil-like strokes drawn in the viewport, in layers, **with keys at frames** (a key holds until the next); the sketch pass renders the strokes black on white through the camera; Redraw reads a sketch (Klein 9B, E81). The Draft starter *From a sketch* makes a clip from it. | `frontend/src/suites/stage/sketch.ts`, `engine.ts`; `.docs/proto03/15`; D212 |

**Missing:** using the sketch *with* the clay — strokes that say what happens at a key ("she points here", an arrow), read alongside the
clay picture rather than instead of it. (Correction to the list of open questions given on 2026-12-16: Q11 was answered and built as K5.)

## 4. A take from the keys (one shot)

| Exists | Where |
| --- | --- |
| **LTX-2.3 beats** — pictures held at frames inside an I2V clip, each with a strength (the I2V recipe's `beats`). | `recipes.py` `I2V.beats`, `engine/graphs.py` `build_i2v` |
| The **guided** clip method (D184, E59): every still of the shot's range is held at its frame as a beat — keys in all but name. | `stageStore.ts` `clipAnchors`, `animateShot` |
| The Draft graph's *Picture to clip* takes pictures held at frames (`key:<frame>` inputs, K3f) and *Clip from depth* likewise. | `kinds.py` (`keyed="picture"`), `nodegraph/starters.py` (`held_at`) |
| **E69**: LTX-2.5 with keys as **guides** moved best (spike code only). | `engine/spikes/e69_clay_keys.py` |

**Missing:** LTX-2.5 as an I2V model with guides in the product (today it is only Post's Detail, `models/specs/ltx25.toml`); the words
for the movement between keys (E69: without them the model jumps); a *From keys* starter.

## 5. Several shots in one pass (multishot)

| Exists | Where |
| --- | --- |
| **E68h**: LTX-2.5, each shot's still placed at its cut (`LTXVAddGuide`) and a screenplay of the shots' words — hard cuts on the frame, the face carried across (spike code only). D200 opted in; Q33 parked its form. | `engine/spikes/e68h_ltx25_more.py`; D200; Q33 |
| Episode's cut (FilmCraft) holds each shot's final; RS10 put each shot's final into the cut. | `.docs/proto01_animate/30`, D126 |

**Missing:** everything in the product — the pass over a range of shots, its windows, cutting the pass back into one take per shot.

## 6. Clay's blocking between the keys

Nothing guides the motion *between* the keys but the words (E69). LTX-2.3's IC-LoRA union (pose / depth guide, ST4 / D76) and *Clip from
depth* exist and could carry Clay's motion as well — not measured together with keys. This is the open risk the spike measures.
