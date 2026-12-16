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

## 4. Waves (added to 04)

| Wave | What | GPU | Needs |
| --- | --- | --- | --- |
| **CV1** | Smooth through a key (smooth, hold; quaternion turns under smooth; the way in on the diamond, the Inspector and the toolbar), *Key between ▸* | no | — |
| **CV2** | Motion trails: a joint's path with key dots and frame ticks, a dot dragged through the pose editor's reach; the trail's rack | no | CV1 (the sampling it draws) |
| **CV3** | Curves for figures: a figure's place, turn and a joint's angles in the Curves view, tangent handles on smooth keys | no | CV1 |
| **WG0** | Spike E86 (§3): W1–W3 on E85's shots | yes, ≈ 45 min, one job at a time | the author's go (given 2026-12-16) |
| **WG1** | Gap words in *From keys*: each gap's line on the shot's keys, joined (W1) for both models; W2 and/or W3 offered as a switch of the run form if E86 says so | rig (KY3's) | KY2, KY3, E86 |

## 5. Questions (added to 05)

| # | Question | Options | Recommended |
| --- | --- | --- | --- |
| **KQ10** | **The way in for a new key.** | (a) smooth; (b) ease, as today; (c) the last way picked | (a): keys stop being stops; old keys keep theirs |
| **KQ11** | **Which joints get a trail.** | (a) the picked joint only; (b) hands, feet and hips at once; (c) the author's pick per figure, kept | (a) by default, (c) from the Pose section |
| **KQ12** | **Curves for figures before or after the trails.** | (a) CV2 then CV3; (b) CV3 first | (a): the trail is where a bad gap is seen; the curve is where it is fine-tuned |
| **KQ13** | **The words' way** (after E86). | W1 only; W1 + W2; W1 + W3; all three | after E86 |
