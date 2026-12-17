# 04 — The waves (proposed)

Each wave ends usable; each closes with its tests, the full e2e alone, and the rig where a model runs (rule 1). Order as recommended in 05.

| Wave | What | GPU | Needs |
| --- | --- | --- | --- |
| **KY0** | Spike E85 (03): keys from real clay (a scratch copy of stubz001; Followed is gone), cases a–e, sheets and videos | yes, 65 min, one job at a time | **done 2026-12-16**: LTX-2.3 beats for *From keys*, the clay's depth as a switch, first keys at the cuts in a pass; drawing the keys is the weak link (03 Results) |
| **KY1** | **Keys in Clay**: ◆ *Key here* at the playhead (timeline toolbar + right-click), the key kept on the shot's version (frame, passes, state), the ◆ on the timeline, the Keys strip under the viewer, move / take again / remove; the key's passes rendered by the page as the Still's are | no | **built 2026-12-16** (D246): the *Shot keys* lane on top of the timeline (D247's lanes), a picture-frame mark, *Shot key* in the transport and the lane's ◆, the strip of keys above the transport; take again / move / remove (asked); out of date from the clay's stamp; the keys on `ShotVersion.keys` |
| **KY2** | **A key into a picture**: *Draw the keys ▶* (Redraw through the Still's model card and run form, the sketch's strokes at the key's frame read with the clay — KQ5); *Edit the key* with *Save and back* (the Frames bench's round trip), the key's pictures kept as its versions; the words of each gap | Klein jobs (the rig: one shot's three keys) | KY1 — **built 2026-12-17** (D246): *Draw the keys ×n ▶* under the Still's form (its model and settings; a job per key, `origin.surface = shot_key`), a key's *Draw it (again) ▶*, *Edit the key…* (World's Edit) and Edit's *Use as the key's picture and back to Clay ▶*, *Its pictures ▸* (drawn / edited versions, its clay), *Use as a shot key* on a sketch key (KQ5); the gap words stay on *From keys* (KY3); **rig done 2026-12-17**: three keys of E85's shot A drawn by Klein 9B through the product path in 125 s (81 s cold, 22 s each warm), no fault |
| **KY3** | **From keys**: a Process kind and a Draft starter — *Picture to clip* with the keys as `key:<frame>` inputs and the gap words joined; LTX-2.3 beats at once; **LTX-2.5 as an I2V model with guides** (its spec's recipe, the engine's guide chain from E68h/E69) if E85 confirms, measured on the rig before it is offered | yes (rig) | KY2, E85 — **KY3a built 2026-12-17**: the Draft starters *From keys* (Picture to clip on LTX-2.3's beats) and *From keys, with the clay's depth* (Clip from depth, the scene's depth sequence rendered first), from the No draft panel and the Shot keys lane (a draft there replaced after asking); gap words on Clip from depth too; **rig done 2026-12-17**: shot A from its three one-seed keys — beats 160 s at 832×480, with the depth 145 s at 1024×576, both crouch → stand → point in one room, no fault; **KY3b built 2026-12-17** (D249): LTX-2.5 an image-to-video model on the LTX chain (its encoder, VAEs, 8 sigmas, fp8), pickable on the clip node; rig 211 s at 1024×576 — every key hit, but a cut from the crouch to standing at 53→54 |
| **KY4** ✓ D250 (built 2026-12-17: KY4a a live *Shot keys* node, KY4b a *Sketch keys* node per sketch layer, KY4c a live *Scene sequence* node) | **Keys in the Draft graph**: the keys shown as the graph's nodes (*Frame* → *Redraw* → an edited picture → `key:`), so a key's change makes the take stale and *Render the stale* re-makes only what changed | no | KY3 |
| **KY5** | **Multishot** (D200, Q33): *Make in one pass ▸* on a range of shots in Episode's cut, the keys placed on the pass's timeline, the screenplay in the run form, windows that meet at cuts, the pass cut back into one take per shot (marked) | yes (rig) | KY3, E85 d–e |

Between the keys (06, the author 2026-12-16):

| Wave | What | GPU | Needs |
| --- | --- | --- | --- |
| **CV1** | Smooth through a key (smooth, hold; quaternion turns under smooth), *Key between ▸* | no | **built 2026-12-16** (D242) |
| **CV2** | Motion trails with key dots and frame ticks, a dot dragged through the pose editor's reach | no | **built 2026-12-16** (D243) |
| **CV3** | Curves for figures: place, turn and a joint's angles in the Curves view, tangent handles | no | **built 2026-12-16** (D244) |
| **WG0** | Spike E86 (06 §3): the words of each gap three ways | yes, 50 min | **done 2026-12-16**: W1 only |
| **WG1** | Gap words in *From keys* (W1 for both models; W2/W3 as a switch if E86 says so) | rig | **built on the Draft graph's Picture to clip 2026-12-16** (D245); *From keys* (KY3) makes that node; the rig with KY3 |

Then, as the author asked: **D240** (fingers as joints in the pose editor) and **D239** (groups of a scene's things — its design first).

D246 (the author, 2026-12-16) shapes KY1 and KY2: the keys on **their own lane** (*Shot keys*, a picture-frame mark, *Take a shot key here*), never touched by the animation keys' commands; a key out of date when the clay at its frame changes; **each key drawn by its own GPU job** with a model card and the full run form; *Edit the key* as World's pictures; a sketch key made a shot key (*Use as a shot key*, drawn from the sketch) only by choice — the sketch lanes stay helpers.

**E87** (2026-12-17, after KY2's rig): the first drawn key as a reference for the others — Klein copies the reference (the later keys lose
their pose; a ghost figure in shot C); **one seed for all of a shot's keys** holds the room and the coat instead. Recommended as D248: *Draw
the keys* with one seed per shot (shown, kept, renewed on request), no drawn key as a reference. Sheets in `engine/spikes/out/e87/`.
