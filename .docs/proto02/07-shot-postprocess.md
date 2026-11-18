<!-- markdownlint-disable MD013 -->
# proto02 · 07 — the shot's post-processing: where it is, what it lacks, where it should go

Written 2026-11-18 at `24e267f`. The author: *"I'd keep [DFR] as a postprocess step — it should be optional and the original video should also be
available (revertable). I'm not sure where the current video (shot) postprocess suite is located — we would also have to evaluate this part of
loom2, because I think it is a very important part of the process, which is currently overlooked (neglected)."* — and: *"I'd like to be in a good
position with the whole shot/clay section before we move onto episode and assembling the final movie."*

Scope: everything that can happen to a shot's video **after its first take exists, up to the shot marked final** — not the Episode cut. The map
comes from a read of the code (file:line below; `fe/` = `frontend/src/`, `be/` = `orchestrator/loom2/`), the central claims checked by hand
(the Takes list, the creative pass on footage, Mark final, a re-performance).

## 1. Where it lives today

There is no post-processing place. It is spread over two of Clay's three modes, both older Animate suites mounted under Clay's shot header
(`fe/ui2/clay/ClayLayer.tsx:37-45, 194-197, 255-267`):

| Where | What is there | Notes |
| --- | --- | --- |
| **Clay › Process** — the steps Source → Still → Generate → **Takes** (`fe/suites/animate/AnimateSuite.tsx` `ProcessColumn`) | the shot's takes, *Use as the shot's clip*, Compare (side by side), FaceSim, Variations / Re-run / the other model, frames out, **Extend** (experimental) | the Takes step lists **every clip in the project**, not the shot's (`animateStore.ts:149` filters by words only); nothing marks the take in use |
| **Clay › Process › Layered** (`fe/suites/stage/FinalPanel.tsx`) | the layered final: the plate (5 methods), each character performed (Wan Animate, in its window), mattes, windows and head boxes, the **owed list** (the plate, performances, face work, lip-sync), the CPU **assembly** | only for shots made *Layered* |
| **Clay › Final** (`fe/suites/animate/FinalSuite.tsx`, `FinalEditor.tsx`) | the **EffectCraft composition**: layers, transforms, masks, 21 effect tiles (Lumetri, curves, sharpen, grain …), the **AI passes** (Clean up · Creative · Face · Lip-sync), voice lines, **Render** (quality, depth, ProRes, RIFE to the shot's rate) | *Compose the take ▶* brings a non-layered shot here as one `footage` layer |
| The shot header's **Version ▾** and the foot | *New version*, *Mark final*, *Perform the owed layers ▶*, *Final ▸*, *Mark the shot final ✓* | |

So the finishing tools exist — some of them deep — but they sit in two places, they are built around the **Layered** route, and a shot made any
other way (From the still, One pass, Speaking — most shots) reaches only a thin part of them.

## 2. The two paths a shot takes

```
Layered:      Scene → Process (Layered) → plate · performances · mattes · face work (owed) → assembly → Final (composition) → Render → Mark final
Everything    Scene → Process (From the still / One pass / Speaking) → a take ─┬─→ Mark final            (a raw take can be marked final)
else:                                                                         └─→ Final: Compose the take ▶ → one footage layer → effects, Clean up → Render
```

## 3. Findings

Graded **A** (wrong today or loses work), **B** (missing for a usable post stage), **C** (rough edges).

| # | Grade | Finding | Evidence |
| --- | --- | --- | --- |
| F1 | A | **Re-performing a character layer deletes the previous performance** — no way back | `be/finals.py:963-977` (`set_frames` removes `frames/`) |
| F2 | A | **"Make the composition again" drops every hand edit**; the composition has no snapshot or history (undo lives only in the EffectCraft session) | `FinalPanel.tsx:277-279`; `be/compositions.py:59-80` |
| F3 | A | **Mark final locks nothing** and needs only a clip — a raw take can be final, and passes and renders still run after it; Episode lays the *newest final's* clip, which can differ from the one marked | `be/story.py:650-662`; `be/routes/finals.py` (state checked at two routes only); `be/timelines.py:209-232` |
| F4 | A | **A render does not become the shot's clip** when one is set (it only fills an empty slot); the assembly's clip never does | `be/engine/finishers.py:1527, 1637` |
| F5 | A | **Non-layered shots get almost no finishing**: on the `footage` layer there is no face pass, no lip-sync pass, no matte; *Creative* is offered but fails at run time ("no depth passes") | `fe/suites/animate/compositionStore.ts:549`; `be/routes/finals.py:1154-1155`; `be/engine/pipeline.py:676-695` |
| F6 | B | **The takes are not the shot's**: the Takes step lists every clip in the project, has no in-use mark, no rating or note; the per-version takes view (`ShotBoard`) is no longer mounted | `animateStore.ts:149`; `fe/suites/story/StoryParts.tsx:715-778` (dead in ui2) |
| F7 | B | **No real compare for video**: side by side only — no wipe, no difference, no take-against-original for passes, no render-against-render; Final's *Before* turns effects off on one frame | `AnimateSuite.tsx` `Compare`; `FinalEditor.tsx:29-32` |
| F8 | B | **No finishing of the picture itself**: no video upscale (SeedVR2 runs on stills; the clip path 18 min, not offered — E66 parked), no restoration, deflicker, stabilise or temporal denoise; a shot stays at its Draft size (832×480 for Wan Animate) | `be/engine/graphs.py:1357-1382`; D153 |
| F9 | B | **No repair inside a take** (paint a thing out, widen) — measured (E68f: VACE 199–220 s, the rest of the take kept) but not built | `.docs/video_models/04-e68-results.md` E68f |
| F10 | B | **No shot-level colour**: effects per layer only, no adjustment layer, no LUT; grading and colour matching exist only in Episode | `fe/suites/story/episode/GradeControls.tsx` |
| F11 | B | **The model's own sound (H3) is lost in the render** — the composition mixes the voice lines only | `be/compositions.py:407-429`; `finishers.py:1609-1613` |
| F12 | B | **No copy of a shot's processing to other shots (RS7) and no batch finish** across shots | `.docs/proto02/03-plan.md` RS7 (not built) |
| F13 | C | **Extend** is not joined to its source and not recorded as one of the shot's takes | `be/routes/clips.py:142-188`; `finishers.py:384-386` |
| F14 | C | The rail and the storyboard cannot tell a raw take from a finished shot ("processed" = any clip in use) | `fe/ui2/clay/railLayout.ts:13-19` |
| F15 | C | Effects show a few dials, none keyframable; B33's "every parameter behind more" not built | `fe/suites/animate/Effects.tsx` |
| F16 | C | The Shot stepper's steps silently rewrite the version's method (One pass / Layered) | `fe/ui2/shots/shotsStore.ts:143` |
| F17 | C | A plate made again overwrites the last one (no plate history) | `be/finals.py`; `FinalPanel.tsx` |

**What already works and should be the model for the rest:** the **pass takes** on a layer — every pass lands as a take beside the layer's
*Original*, any one shown, any one dropped, the layer's edits kept when swapping (`FinalEditor.tsx:244-256`; `be/compositions.py:350-375`).
That is exactly the "optional, and the original stays available" the author asks of DFR.

## 4. What the post stage should be (proposal)

**One place, every shot, every step revertable.** Clay › **Final** becomes the shot's finishing bench for *every* shot, not only Layered ones:

1. **The shot's take list** (fixes F6, F14): the takes of *this* shot version, the one in use marked, a star / note, the Compare with a
   **wipe** and a **difference** (F7). The shot's clip is chosen here.
2. **A finishing chain on the chosen take**, step by step, each step a **version beside its input** (the pass-take pattern, F1, F17):
   - *repair* (VACE: paint out, widen — F9), *face* and *lip-sync* (F5: on footage too), *clean up*, *creative*;
   - **detail / upscale** — **D202's DFR as a v2v step** (see §5), SeedVR2 for the cheap ×2 when it is offered (F8);
   - *frame rate* (RIFE), *colour* at the shot (an adjustment layer or a LUT, F10), the *sound* kept (F11);
   - each step optional, its parameters shown (G2), any step switched off or its version dropped — **the original is always one click away**.
3. **Render** makes *the* finished clip of the shot, which becomes its clip (F4); **Mark final** locks the version (no step runs after it; a
   *New version* opens it again) and Episode lays exactly what was marked (F3).
4. **Copy this shot's chain to other shots** and **finish several shots in a row** through the queue (RS7, F12).

The Layered pipeline stays where it is (the plate, the performances, the mattes are *making* the shot, not finishing it); what it produces enters
the same take list and the same chain.

## 5. Where DFR goes (D202)

As tested (E68h), DFR is a **generator**: its first stage makes the motion anew from the start picture — as a post step on a take it would
re-perform the shot (the same trap as multishot as a finishing pass). What fits a post step is **DFR's second and third stages on the take
itself**: the take encoded as the half-size reference, the pixel IC-LoRA at ×2 (its card: it "carries over composition, motion and subject
identity from the reference"), then the temporal ×2 to 48 fps. That keeps the take's motion and adds the detail. **It needs a spike first**
(proposed E70): three takes — an LTX-2.3 Draft, a Wan Draft (832×480) and a Wan Animate performance — through stages 2–3, scored for how
closely the motion follows the take (frame difference to the take upscaled), FaceSim, detail, time and VRAM.

## 6. Order (proposed)

1. **F3, F4, F1, F2** — the faults that lose work or show the wrong clip (small; no new models).
2. **The take list and the compare** (F6, F7, F14).
3. **The finishing chain** on every shot with versions (§4.2), footage parity (F5), the sound (F11), colour at the shot (F10).
4. **E70**, then **DFR as a step** (D202), **VACE repair** (F9), the upscaler (F8).
5. **Copy the chain / finish several** (RS7, F12).

## 7. Questions for the author

1. Should Clay › **Final** become the one finishing place for every shot (§4), with the Layered making staying in Process?
2. **Mark final** as a lock (nothing runs after it; New version to change it) — yes?
3. Per-step versions: is "every step lands beside its input, the original always one click away" the revert you mean, or do you also want a
   whole-shot snapshot ("the shot as it was yesterday")?
4. Which finishing steps matter most to you first: detail (DFR), repair (VACE), face / lip-sync on any shot, colour, or the take list and compare?
5. Run E70 (DFR on existing takes) before anything of D202 is built?

## 8. The author's answers (2026-11-18 14:01) → D203

1. **Clay assembles the first video draft; Final post-processes it** — "it should look like a separate suit (effectscraft) but with clay
   references perhaps — the connection of the final / postproc flows with clay should be investigated".
2. **Shots are not versioned** ("closely coupled with the shot in the graph and clay scene … a way to copy the content from one shot to the
   other … should be sufficient") — §4's versions and *New version* to unlock are dropped.
3. **Revert = a layer**: every step creates a new layer in the EffectCraft-like suite; made invisible, the layers below render.
4. **Evaluate the post-processing suite first, then make the list** → proto02 08.
5. **E70 yes** (DFR on existing takes).
