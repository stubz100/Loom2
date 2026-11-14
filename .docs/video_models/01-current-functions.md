# 01 — The functions that make video today

Code read at c3d2695. A *function* is one job loom2 sends to a video model; the model is picked from the specs (D65), never named in code.

## 1. Inventory

| # | Function | Where the author starts it | Model today | Measured on the rig |
| --- | --- | --- | --- | --- |
| F1 | **Image to video** — a still and words become a clip | Clay › Process (*From the start still*), World › Sketches › Motion test, *Try the other model* | **Wan 2.2 I2V** (default) · LTX-2.3 · H3 (after the licence tick) | Wan Draft 99–125 s warm (RS6i, D198); LTX 141 s per 121 f @ 1024×576 (E5b); H3 138 s per 5 s with sound (E64) |
| F2 | **First + last frame** — the clip ends on a picture | the same form's *end* slot | **Wan 2.2** (`WanFirstLastFrameToVideo`) · LTX (end guide) · H3 (native FL2VA) | Wan reached the end pose (E4); H3 best of three on bench 03 (E64) |
| F3 | **Keyframe beats** — stills at chosen frames | the form's beats; the stage clip's anchors (D184) | **LTX-2.3** only (`LTXVAddGuide`) | E61: anchors keep the street for 10 s |
| F4 | **Camera moves** — pan, tilt, zoom, roll | the form's camera row | **Wan 2.2 Fun-Camera** | every move as told, 105–168 s (E41 → D156) |
| F5 | **Extend** (experimental) — continue a clip | a clip's *Extend* | **LTX** (9-frame lead-in) · **Wan** (last frame) | seam 1.46 (D88) |
| F6 | **Speaking** (experimental) — a talking clip from a voiced line | Process › Speaking | **Wan 2.2 S2V** | English only, ≤ 4.8 s, 282 s at Fast (D88; E18: 520–999 s) |
| F7 | **The stage clip** — Clay's blocking becomes a clip | Process › stage clip (`guided` / `animate`) | **LTX-2.3 IC-LoRA** on the depth or pose pass · **Wan Animate** on the pose | IC-LoRA guide (CA3); Animate PCK 0.81–1.0 (E19) |
| F8 | **A character's performance** (Layered) | Final › a character layer | **Wan 2.2 Animate** on the pose guide with the reference, in windows (D163), batch after batch | 264–297 s a window (E19) |
| F9 | **The face pass** | Final › a layer's passes › Face | **Wan Animate** at 512² on the head | E29b |
| F10 | **The lip-sync pass** | Final › a layer's passes › Lip-sync | **S2V** talking head as **Animate**'s face video | r 0.635 (D88) |
| F11 | **The cleanup pass** | Final › a layer's passes › Cleanup | **Wan 2.2 low-noise expert** over the clip at a low strength | hands improved (E24 A2) |
| F12 | **The creative pass** | Final › a layer's passes › Creative | **LTX-2.3** locked to the layer's depth | E24 C3 |
| F13 | **The plate along the path** | Final › the plate, *generated* | **LTX-2.3** on the bare set's depth + anchor stills | PF1, E61 |
| F14 | **Crowd and walkers loops** on a place | World › a place › Crowd / Walkers | **Wan 2.2** first = last frame (D173, D174) | E49–E53 |
| F15 | **A character's test animation** | World › a character › Clay › Test | **Wan Animate** on a turn-on-the-spot pose sequence | CA0 |

Video work that is **not** a generative video model: RIFE (16 → 24 fps conform), SAM 3 (mattes through a clip), LatentSync (the lip-sync
tool on a finished clip, D118), EffectCraft (compositing), SeedVR2 (stills only — its clip path took 18 min, not offered, D153).

**Count:** Wan in 11 (F1, F2, F4, F5, F6, F8, F9, F10, F11, F14, F15), LTX-2.3 in 7 (F1, F2, F3, F5, F7, F12, F13), H3 in 2 (F1, F2).
Wan Animate alone carries four (F7, F8, F9, F15) — the most concentrated dependency.

## 2. Other models for the same function

✓ = loom2 has it; **native** = the pinned engine has the nodes (no custom node, no pin bump); licences in [03](03-candidates-and-spike.md).

| # | Today | Candidates | What a candidate would change |
| --- | --- | --- | --- |
| F1 | Wan · LTX · H3 ✓ | **LTX-2.5** (encoder native) · **Kandinsky 5 I2V** Lite 2B / Pro 19B (native, MIT) · Wan 2.2 TI2V-5B (native; rejected once — identity, an RDNA4 colour bug) | variety of look and motion; Kandinsky Lite as a fast preview tier; LTX-2.5 1080p |
| F2 | Wan · LTX · H3 ✓ | **Wan 2.2 Fun InP** (native `WanFunInpaintToVideo`) · LTX-2.5 | Fun InP is Wan's answer to the morph through long gaps (04 §5c) |
| F3 | LTX ✓ | **H3 guides** (`MiniMaxH3AddGuide`: a picture, a short clip or a voice at any frame) · **Wan VACE** (reference frames at indices) | beats on the model with the best motion; beats with Wan's identity |
| F4 | Fun-Camera ✓ | **Wan Move / Track** (native: paths drawn on the still) · LTX-2.5 camera prompts | a move drawn rather than picked from a list ([02](02-new-uses.md) U2) |
| F5 | LTX · Wan ✓ | **H3 guide** with the previous clip's last second at frame 0 · **S2V Extend** (native) · LongCat-Video (custom node) | a continuation that keeps the motion, not just the last frame |
| F6 | S2V ✓ | **InfiniteTalk** (native, Apache) · **HuMo** (native, Apache) · **H3** with the line as an audio reference | beyond 4.8 s; possibly beyond English (to be measured) |
| F7 | LTX IC-LoRA · Animate ✓ | **Wan 2.2 Fun Control** (depth / pose, native) · **VACE** (control) · **H3 Fun ControlNet Union** (depth, pose, + inpaint; H3's licence to read) | Wan's identity or H3's motion on Clay's blocking |
| F8 | Animate ✓ | **Wan Animate 2** (native `WanAnimate2ToVideo`) · Fun Control pose + a reference · H3 ControlNet pose + reference | the newer Animate; a second engine for the busiest function |
| F9 | Animate ✓ | Animate 2 · HuMo (head + audio) | — |
| F10 | S2V + Animate ✓ | InfiniteTalk or HuMo as the face video | longer lines, fewer chained models |
| F11 | Wan low-noise ✓ | LTX-2.5 at a low strength · VACE (video-to-video) | — |
| F12 | LTX depth ✓ | H3 ControlNet depth · Fun Control depth · VACE | a repaint with another model's look |
| F13 | LTX depth + anchors ✓ | H3 ControlNet depth + H3 guides · Fun Control depth | the plate on the model whose motion and holding were best in E64 |
| F14 | Wan FLF ✓ | H3 first = last · LTX loop · Kandinsky ✗ (no end frame) | — |
| F15 | Animate ✓ | Animate 2 | — |
