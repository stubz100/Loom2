# 02 — The flow, screen by screen (proposed)

One shot, three keys, then a range of shots in one pass. Every action a command with a mouse placement (D32); help behind a ? (D116).

## A. Clay › Scene: take the snapshots

- Move the playhead to a moment of the blocking; **◆ Key here** (the timeline's toolbar and its right-click). The page renders the
  scene's passes at that frame through the shot's camera — clay, pose, depth, the sketch if one is drawn there — and keeps them as a
  **key** of the shot's version: its frame, its passes, nothing generated yet (CPU, a second).
- The timeline shows each key as a ◆ at its frame; a **Keys strip** under the viewer shows them as pictures in order (as the Frames
  bench's strip does), each with its state: *clay* → *drawn* → *edited*.
- A key's right-click: *Go to its frame*, *Move to the playhead*, *Take it again* (the clay changed), *Remove*.

## B. Each key made into a picture

- **Draw the keys ▶** (one click, the Still's model card and its run form — G2): Redraw for every key still in clay, one GPU job each
  on the queue; the clay picture, its other passes and any strokes at that frame go to the model, as the Still does today.
- **Edit the key** (its right-click, or a double-click on it): the picture opens in Edit (Instruct, AI Fill, Refine, the hand tools);
  **Save and back** puts the result in as the key's picture and returns to Clay — the Frames bench's round trip (FB3), for a key. The
  earlier pictures stay as the key's versions (back to one from its right-click).
- **The words between keys**: under the strip, one line for each gap — what happens from this key to the next ("she rises slowly and
  turns to the city"). E69: without them the model jumps to the next key. The shot's own words stay the scene's description.

## C. The take from the keys (one shot)

- Clay › Process (or Draft's starters): **From keys** — a clip that starts on the first key, holds every later key at its frame, the
  words of each gap in order; its run form shows the model (LTX-2.5 with guides if E85 confirms E69, LTX-2.3 beats meanwhile), the keys'
  strength, the size and length, the seed. In the Draft graph it is *Picture to clip* with `key:<frame>` inputs (K3f), so the graph shows
  and re-runs it like every other draft.
- The take lands among the shot's takes; Post works on it as on any take.

## D. A range of shots in one pass (multishot, D200)

- Episode's cut (or Shots' storyboard): select consecutive shots that have keys → **Make in one pass ▸**: one LTX-2.5 pass in which each
  shot's keys sit at their place on the pass's timeline, each shot's first key at its cut, the shots' words joined as a screenplay
  (shown and editable in the run form — G2).
- The pass is cut back at the cuts into **one take per shot**, each marked *one pass with shots 3–5*; a shot stays its scene (D197).
- A range longer than one pass (measured: 3 shots, 10 s, 7.9 GB) is made in windows that meet at a cut — a cut is where a window may end.

## The clicks (one shot, three keys, one edited)

| Step | Today | Proposed |
| --- | --- | --- |
| three snapshots | move the playhead + *Make the still ▶*, ×3 (each a GPU job, ≈ 8 s warm) — 6 clicks | move the playhead + ◆, ×3 — 6 clicks, no GPU |
| drawn | (made by the step above) | *Draw the keys ▶* — 1 click, 3 jobs |
| one edited | *Open in Edit* from the Bin (find it first), edit, save — the edited picture is not a key any more | right-click › *Edit the key*, edit, *Save and back* — 3 clicks |
| the words between | the shot's one prompt, by hand | two lines under the strip |
| the take | the guided method in the old Stage path, or a Draft graph wired by hand (*Frame* → *Redraw* → `key:` inputs) | *From keys ▶* — 2 clicks |
