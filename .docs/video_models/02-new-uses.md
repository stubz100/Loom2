# 02 — Uses beyond today's

What other video models could add that loom2 does not do at all. Each names the models that could do it (*native* = the pinned engine has
the nodes), the surface it would live on, and how it sits with D197 (G4: a shot's clips start from its clay; free image to video stays in
World › Sketches).

| # | Use | What the author gets | Models | Surface · fit |
| --- | --- | --- | --- | --- |
| U1 | **Video from references** | a character (and a place, a prop) from their Cast / World pictures — up to 9 — without a start still; `<Picture 2> walks to <Picture 4>` | **H3 Ref2VA** (native, also clips and voices as references) · **Wan Phantom** (native, Apache) · VACE R2V | Sketches first (a mood test); in a shot only with the clay as one reference (G4) |
| U2 | **Motion drawn as a path** | drag on the still where the hand, the head or the car goes — the mouse-first answer to "the prompt alone moves nothing" (E4b) | **Wan Move** (`WanMoveTrackToVideo`, native) · Wan Track (native) | the image-to-video form: a *Path* tool on the start slot (rule 3: mouse-first) |
| U3 | **Long dialogue** | a line of any length, other languages possibly, more than one speaker | **InfiniteTalk** (native) · **HuMo** (native) · H3 with an audio reference | Process › Speaking; Final's lip-sync pass (F10) |
| U4 | **Sound made with the clip** | footsteps, rain, the room's tone, in sync — not only the voice and the library | **H3** (✓ does it, D193) · **LTX-2.x** (makes audio; loom2 drops it today) | the clip's sound lane in Episode (CE3) |
| U5 | **Fix one thing inside a take** | paint over a hand, a prop, a passer-by in a finished clip — the rest kept | **VACE** (native, mask) · **Wan Fun InP** · **H3 Fun ControlNet inpaint** | Final › a layer's passes (a *Repair* pass with a painted mask) |
| U6 | **Widen a take** | 16:9 → 2.39:1 or 9:16 without a new render | **VACE outpaint** (native) | Episode / Final › Output |
| U7 | **Restyle a take** | the same motion in another look (a lookdev pass, a period grade) | **H3 ControlNet** (depth / HED from the take) · **Fun Control** · VACE | Final › passes (beside Creative, F12) |
| U8 | **Longer single shots** | 10–15 s in one generation instead of 5 s + Extend | **H3** (trained 124–362 frames, up to 15 s) · LTX-2.5 · LongCat-Video (custom node) | the form's length (D96: 20 s cap) |
| U9 | **A fast motion preview** | a seconds-long rough of the move before the real clip — the board's animatic in motion | **Kandinsky 5 Lite** (2B) · Wan TI2V-5B | Process: a *Preview* tier; Shots' storyboard Play |
| U10 | **Text to video for B-roll** | an establishing shot or a cutaway with no still at all | H3 T2V · Kandinsky 5 T2V · Wan T2V (all native) | World › Sketches only (G4) |
| U11 | **Music and dance** | a figure moving to a track | **Wan Dancer** (native) | niche — Clay's Test or a Sketch |
| U12 | **1080p delivery from the model** | a hero take made at 1080p, not upscaled | **LTX-2.5** (1920×1088) | Final › Output — VRAM to be measured |
| U13 | **Music for the cut** (not video, but in the same engine) | a score sketch under the episode | **MiniMax Music 3** · ACE-Step 1.5 (both native) | Episode's music lane — a separate study |

**The four with the most weight for the storyboard:** U1 (characters from their references keep identity across shots), U2 (motion
control with the mouse), U3 (dialogue is the backbone of a storyboard), U5 (fixing a take instead of rolling it again).
