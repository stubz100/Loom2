# 06 — Between the keys: curves in Clay and words for each gap (proposed 2026-12-16)

The author, after E85: *"adding keyframes might not be enough — I remember in akeytsu you had curves connecting the animation keyframes,
perhaps this is something we could leverage here? I was also thinking about prompt guidance between keyframes could have an impact on
animation smoothness."* Two halves: how Clay moves a figure between its own keys (the blocking), and what the video model is told about
the movement between the picture keys (the words). They meet in the clay's depth (D241's switch): the only path by which Clay's motion
between keys reaches a clip.

## 1. What Clay does between keys today

`frontend/src/suites/stage/anim.ts` samples every key; every pass (clay, depth, pose, the final's layers) reads it, so what follows is
what the video gets.

| What | Today | What it does to motion |
| --- | --- | --- |
| How a key is reached | `ease: 'linear' \| 'ease'` on the key; **every figure and camera key is made `'ease'`** (`stageStore.ts` 558, 671, 685) and **nothing in the UI changes it** (only K7c's property keys have a right-click ease) | `'ease'` is smoothstep: the speed falls to zero at every key, so three keys in a row give move, stop, move, stop |
| Positions (a figure's place, a camera) | a straight line between two keys | no arcs: a figure passing through a key turns a corner there |
| Turns (the figure, every joint, the fingers) | each Euler angle blended on its own (`lerpDeg`) | a hand can take an odd path; a large turn about two axes wobbles; no way to hold a turn's speed across a key |
| A preset change | snaps at the halfway point unless both keys carry every joint (CA1) | a pose can jump in the middle of a gap |
| Seeing the motion | the timeline's diamonds; the walk path on the floor; the Curves view (K7c) **for lights and visibility only** | the path a hand or the hips take between keys is not visible anywhere |

## 2. Curves in Clay (the akeytsu idea)

akeytsu's point is that the keys are only half of an animation: the other half is the curve that joins them — seen as a trail in the
viewport and shaped as a graph. Four tools, all in the page (CPU, no model), each a command with its mouse placements (D32), each value
in a rack (D233):

1. **Smooth through a key** (CV1). A key gains two more ways in, beside *straight* and *ease*: **smooth** (the motion passes through the
   key without stopping — a Catmull-Rom spline through the neighbouring keys for positions, a squad of quaternions for turns) and
   **hold** (the state holds until the next key, a cut in motion). Turns of every key are blended as whole rotations (quaternions) under
   smooth; *straight* and *ease* keep today's per-angle blend, so **every scene made so far moves exactly as it does now**. A key's way
   in is picked from its diamond's right-click, the Inspector's key row and a timeline toolbar button over the selected keys.
2. **A key in between** (CV1). *Key between ▸ 25 % · 50 % · 75 %* on a gap (the timeline's right-click between two diamonds, and the
   playhead's toolbar): a key placed at the playhead, its state the blend of its neighbours at that share — the quick way to shape a gap
   before nudging a joint.
3. **Motion trails** (CV2). The path of a picked joint — a hand, a foot, the hips, the head, the camera — drawn in the viewport over the
   scene's frames: a dot at each key, a tick at each frame (their spacing is the speed), fading away from the playhead. A key's dot can be
   dragged: the joint moves there at that key through the pose editor's reach (the arm or leg follows), one undo step. Trails show per
   figure from its right-click and the Pose section; how many frames each side, ticks every n frames and the colours are the rack's.
4. **Curves for figures** (CV3). K7c's Curves view gains a figure's channels: its place (x, y, z), its turn, and the picked joint's three
   angles, each a band; a key is a handle, a smooth key shows its two tangent handles, and dragging one shapes the ease out of and into
   it separately (the Bézier handles of Blender's Graph Editor and akeytsu's curves). A band's right-click picks the way in for the keys
   it holds.

The data stays the same file (house rule 4): `ObjectKey.ease` and `CameraKey.ease` widen to `'linear' | 'ease' | 'smooth' | 'hold'`, and a
smooth key may carry `tangents` (the in/out weights the Curves view writes). Old keys read as before. A scene's depth and pose passes
re-render from the same sampling, so *Render the stale* picks up a reshaped gap.

## 3. Words for each gap

E69 showed that the words must describe the movement between the keys, or the model jumps to the next one. E85 used one sentence per shot
in order ("crouches, then rises, then points"). Three ways to give each gap its own words:

| Way | How | Today |
| --- | --- | --- |
| **W1. Gap words, joined** | each gap of the shot's keys has its line (KY2's "words of each gap"); *From keys* joins them in order ("First … Then … Finally …") into the one text either model reads | builds on what exists; LTX-2.3 and LTX-2.5 both |
| **W2. A clip per gap, chained** | each gap is its own clip — its first key as the start, its last as a beat, its own words; the next gap starts from the previous gap's last frame | built from existing pieces; one job per gap; risks a seam (a change of pace or look at the key) |
| **W3. Words that change inside one clip** | LTX-2.3 sampled in context windows (the pinned engine's `LTXVContextWindows`), each window given its gap's words (`split_conds_to_windows`); the engine's windows already carry LTX's key guides | the windows split the clip by position, not at the keys' frames — exact only when the keys are evenly spaced; experimental (the node says so) |

Spike **E86** measures them on E85's two full-figure shots, with the same keys and seed: W1 on LTX-2.3 and on LTX-2.5, W2, W3, and W3 with
one text (the windows alone, the control), against E85's one-sentence clips. Beside E85's measures (PCK at the keys, one figure, jumps):
**the seam** (the change across the middle key's frame over the median) and **how even each gap's motion is** (the share of a gap's
change in its five largest frame steps — a jump crowds it, a smooth move spreads it). The result picks the way of WG1 (§4) and
whether W2 or W3 is offered beside W1.

### E86's results (2026-12-16 18:05–18:54, journal 2026-12-16 18:56)

E85's two full-figure shots, E85's keys and seed, one job at a time, **no GPU fault** (`engine/spikes/e86_gap_words.py`, out in
`engine/spikes/out/e86/`). PCK at the three keys was 1.0 for every way but W3 (0.78 at shot 1's middle key); one figure in every clip.

| Way | Time per shot | Seam at the middle key (shots 1 / 2) | Gaps' top-5 share (lower = more even) | Jumps | By eye |
| --- | --- | --- | --- | --- | --- |
| **w0** one sentence (E85 a) | 132–161 s | ×4.2 · ×1.7 | 0.29 0.29 · 0.24 0.32 | ×10.2 · ×4.6 | the bar |
| **W1** gap words, LTX-2.3 | 138–166 s | ×8.6 · ×6.9 | 0.30 0.29 · 0.34 0.31 | ×14.5 · ×9.4 | as w0; a sharper step at the middle key |
| **W1** gap words, LTX-2.5 | 262–360 s | **×0.8 · ×1.1** | 0.39 0.45 · 0.49 0.60 | ×38.7 · ×45.0 | crosses the middle key smoothly; jumps elsewhere (the coat change), the umbrellas flung wide |
| **W2** a clip per gap | 191–203 s (2 jobs) | ×6.4 · ×2.9 | **0.19** 0.29 · 0.29 **0.20** | ×9.6 · ×6.3 | the most even gaps by number, but the action drifts: she stands at once (shot 1), swings the umbrellas overhead before the wave (shot 2) |
| **W3** windows, gap words | 165–174 s | ×3.1 · ×1.3 | 0.30 0.30 · 0.60 0.41 | ×16.2 · ×37.5 | shot 2 stands still through the first window, then jumps |
| **W3c** windows, one text | 161–169 s | ×2.7 · ×0.7 | 0.27 0.29 · 0.24 0.40 | ×13.0 · ×15.3 | **the windows themselves damage the clip**: a frame of coloured noise (shot 1), a mangled kick (shot 2) |

What it says:

1. **Words per gap don't smooth LTX-2.3.** Joined gap words (W1) behave like one well-written sentence; the seam at the middle key got
   sharper, not softer. Their value is the author's: writing what happens in each gap beside its keys.
2. **LTX-2.5 is the one that crosses a key smoothly** (seam ×0.8–1.1, every other way ×1.3–8.6) — at twice the time, and with jumps where
   its keys disagree (E85's coat). The smoothness lever is the model (D241's choice per take) and the clay's depth, not the words.
3. **A clip per gap (W2)** spreads the motion most evenly in a gap but loses the action between the keys, and costs a second job.
4. **Context windows (W3) are not usable** on LTX-2.3 at this length: the control with one text already broke frames.

**KQ13, recommended: W1 only** — each gap's line on the keys, joined for either model; W2 and W3 not offered.

## 4. Waves (added to 04)

| Wave | What | GPU | Needs |
| --- | --- | --- | --- |
| **CV1** | Smooth through a key (smooth, hold; quaternion turns under smooth; the way in on the diamond, the Inspector and the toolbar), *Key between ▸* | no | **built** (D242) — the way in on the diamond and the toolbar |
| **CV2** | Motion trails: a joint's path with key dots and frame ticks, a dot dragged through the pose editor's reach; the trail's rack | no | **built** (D243) — brightness and ticks as two selectors (display, not a calculation) |
| **CV3** | Curves for figures: a figure's place, turn and a joint's angles in the Curves view, tangent handles on smooth keys | no | **built** (D244) — a key's tangent weights shared by its channels |
| **WG0** | Spike E86 (§3): W1–W3 on E85's shots | yes, 50 min, one job at a time | **done 2026-12-16**: W1 only (§3 results) |
| **WG1** | Gap words in *From keys*: each gap's line on the shot's keys, joined (W1) for both models; W2 and/or W3 offered as a switch of the run form if E86 says so | rig (KY3's) | **built 2026-12-16** (D245) on *Picture to clip* — W1 only; the keys' own record (KY2) will carry the lines |

## 5. Questions (added to 05)

| # | Question | Options | Recommended |
| --- | --- | --- | --- |
| **KQ10** ✓ D254 | **The way in for a new key.** — *answered: (a) smooth* | (a) smooth; (b) ease, as today; (c) the last way picked | (a): keys stop being stops; old keys keep theirs |
| **KQ11** ✓ D254 | **Which joints get a trail.** — *answered: as built (one trail, the picked joint or a chosen end, for the session)* | (a) the picked joint only; (b) hands, feet and hips at once; (c) the author's pick per figure, kept | (a) by default, (c) from the Pose section |
| **KQ12** ✓ D254 | **Curves for figures before or after the trails.** — *settled by the build: CV2, then CV3* | (a) CV2 then CV3; (b) CV3 first | (a): the trail is where a bad gap is seen; the curve is where it is fine-tuned |
| **KQ13** ✓ D245 | **The words' way** (after E86). — *taken as recommended with the author's go for WG1: W1 only* | W1 only; W1 + W2; W1 + W3; all three | **W1 only** (E86: words don't smooth LTX-2.3; W2 drifts the action, W3's windows break frames) |
